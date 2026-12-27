import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";
import { canUseFirestore, getFirebaseFirestore } from "@/lib/firebase/firestore";
import { normalizeEmail } from "@/lib/company/email";
import { accountIdForEmployee, withoutDeparted } from "@/lib/company/membership";
import { normalizeJoinCode } from "@/lib/company/join-code";
import {
  joinCodeIsCurrent,
  draftRotaPayload,
  privateCompanyPayload,
  publishedSchedulePayload,
  rosterPayload,
} from "@/lib/security/policy";
import type { HoursChange } from "@/lib/hours/review";
import { mergeRota } from "@/lib/rota/week";
import { isPastShift } from "@/lib/shift-utils";
import { civilInterval } from "@/lib/time/interval";
import { DEFAULT_BUSINESS_TIMEZONE } from "@/lib/time/zoned";
import {
  decideAssignment,
  decideBooking,
  decideCancellation,
  decideConfirmation,
  openingFromShift,
  openingWrite,
  readOpening,
  signupDocumentId,
  MAX_CLAIMED_SHIFTS,
  MAX_TRACKED_SHIFTS,
  type BookedSignup,
  type HeldShift,
  type ShiftWriteResult,
} from "@/lib/shifts/booking";
import type {
  Company,
  CompanyMembership,
  HoursEntry,
  AvailabilityWindow,
  Shift,
  ShiftSignup,
  ShiftTemplate,
  TimeOffRequest,
  User,
} from "@/types";

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

export function isPermissionDenied(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error)) return false;
  const code = String((error as { code?: string }).code);
  return code === "permission-denied" || code === "permission_denied";
}

export const COMPANY_READ_ERROR =
  "Could not load your company. Check your connection and try again.";

export class CompanyReadError extends Error {
  readonly denied: boolean;

  constructor(message = COMPANY_READ_ERROR, denied = false) {
    super(message);
    this.name = "CompanyReadError";
    this.denied = denied;
  }
}

function failRead(error: unknown, message = COMPANY_READ_ERROR): never {
  if (error instanceof CompanyReadError) throw error;
  const denied = isPermissionDenied(error);
  throw new CompanyReadError(
    denied ? "You don't have access to this company right now." : message,
    denied,
  );
}

function deniedOnly(error: unknown): boolean {
  return error instanceof CompanyReadError && error.denied;
}

function isoFromMillis(value: unknown): string | undefined {
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  if (typeof value === "string" && value) return value;
  return undefined;
}

function stamp(value: unknown): string {
  if (typeof value === "string" && value) return value;
  if (value instanceof Date) return value.toISOString();
  return new Date().toISOString();
}

export async function loadMembershipRemote(
  userId: string | null | undefined,
): Promise<CompanyMembership | null> {
  if (!userId || !canUseFirestore()) return null;
  try {
    const snap = await getDoc(doc(getFirebaseFirestore(), "memberships", userId));
    if (!snap.exists()) return null;
    const data = snap.data();
    const role = data.role === "ADMIN" || data.role === "EMPLOYEE" ? data.role : null;
    if (!role || typeof data.companyId !== "string" || typeof data.employeeId !== "string") {
      return null;
    }
    return {
      userId: typeof data.userId === "string" ? data.userId : userId,
      companyId: data.companyId,
      employeeId: data.employeeId,
      role,
    };
  } catch (error) {
    failRead(error);
  }
}

export async function loadCompanyIdForOwnerRemote(
  ownerId: string | null | undefined,
): Promise<string | null> {
  if (!ownerId || !canUseFirestore()) return null;
  try {
    const snap = await getDoc(doc(getFirebaseFirestore(), "owners", ownerId));
    if (!snap.exists()) return null;
    const companyId = snap.data()?.companyId;
    return typeof companyId === "string" ? companyId : null;
  } catch (error) {
    failRead(error);
  }
}

export async function loadCompanyIdForEmailRemote(
  email: string | null | undefined,
): Promise<string | null> {
  if (!canUseFirestore()) return null;
  const normalized = normalizeEmail(email);
  if (!normalized) return null;
  try {
    const snap = await getDoc(doc(getFirebaseFirestore(), "emails", normalized));
    if (!snap.exists()) return null;
    const companyId = snap.data()?.companyId;
    return typeof companyId === "string" ? companyId : null;
  } catch (error) {
    failRead(error);
  }
}

export async function loadCompanyIdForJoinCodeRemote(code: string): Promise<string | null> {
  if (!canUseFirestore()) return null;
  const normalized = normalizeJoinCode(code);
  if (normalized.length < 10) return null;
  try {
    const snap = await getDoc(doc(getFirebaseFirestore(), "joinCodes", normalized));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (!joinCodeIsCurrent(normalized, typeof data.expiresAt === "number" ? data.expiresAt : null)) {
      return null;
    }
    return typeof data.companyId === "string" ? data.companyId : null;
  } catch (error) {
    // The rules answer the same way for a code that is wrong, replaced or expired.
    if (isPermissionDenied(error)) return null;
    failRead(error, "Could not check that code. Check your connection and try again.");
  }
}

function userFromRoster(data: Record<string, unknown>, email = ""): User {
  return {
    id: asString(data.id),
    name: asString(data.name, "Employee"),
    email,
    role: "EMPLOYEE",
    companyId: asString(data.companyId),
    createdAt: asString(data.createdAt, new Date().toISOString()),
    ...(asString(data.leftAt) ? { leftAt: asString(data.leftAt) } : {}),
    ...(Array.isArray(data.areas)
      ? { areas: data.areas.filter((area): area is string => typeof area === "string") }
      : {}),
  };
}

function signupFromDoc(id: string, data: Record<string, unknown>): ShiftSignup {
  return {
    id,
    shiftId: asString(data.shiftId),
    employeeId: asString(data.employeeId),
    status: data.status === "CONFIRMED" ? "CONFIRMED" : "SELECTED",
    selectedAt: asString(data.selectedAt, new Date().toISOString()),
    confirmedAt: typeof data.confirmedAt === "string" ? data.confirmedAt : null,
  };
}

function hoursFromDoc(id: string, data: Record<string, unknown>): HoursEntry {
  return {
    id,
    shiftId: asString(data.shiftId),
    employeeId: asString(data.employeeId),
    startTime: asString(data.startTime),
    endTime: asString(data.endTime),
    note: typeof data.note === "string" && data.note ? data.note : null,
    status: data.status === "APPROVED" ? "APPROVED" : "SUBMITTED",
    submittedAt: asString(data.submittedAt, new Date().toISOString()),
    sentStartTime: asString(data.sentStartTime) || null,
    sentEndTime: asString(data.sentEndTime) || null,
    reviewNote: asString(data.reviewNote) || null,
    reviewedAt: asString(data.reviewedAt) || null,
  };
}

function asShifts(value: unknown): Shift[] {
  if (!Array.isArray(value)) return [];
  return clone(value) as Shift[];
}

function availabilityFromDoc(id: string, data: Record<string, unknown>): AvailabilityWindow | null {
  const employeeId = asString(data.employeeId);
  const kind = data.kind === "date" ? "date" : data.kind === "recurring" ? "recurring" : null;
  const startTime = asString(data.startTime);
  const endTime = asString(data.endTime);
  if (!employeeId || !kind || !startTime || !endTime || typeof data.available !== "boolean") return null;
  const weekday = typeof data.weekday === "number" && data.weekday >= 0 && data.weekday <= 6 ? data.weekday : null;
  const date = asString(data.date);
  return {
    id,
    employeeId,
    kind,
    weekday: kind === "recurring" ? weekday : null,
    date: kind === "date" && date ? date : null,
    startTime,
    endTime,
    available: data.available,
    note: asString(data.note) || null,
    updatedAt: asString(data.updatedAt, new Date().toISOString()),
  };
}

function timeOffFromDoc(id: string, data: Record<string, unknown>): TimeOffRequest | null {
  const employeeId = asString(data.employeeId);
  const startDate = asString(data.startDate);
  const endDate = asString(data.endDate);
  const status = data.status;
  if (!employeeId || !startDate || !endDate) return null;
  if (status !== "pending" && status !== "approved" && status !== "rejected") return null;
  const startTime = asString(data.startTime);
  const endTime = asString(data.endTime);
  return {
    id,
    employeeId,
    startDate,
    endDate,
    startTime: startTime || null,
    endTime: endTime || null,
    reason: asString(data.reason) || null,
    status,
    reviewNote: asString(data.reviewNote) || null,
    createdAt: asString(data.createdAt, new Date().toISOString()),
    reviewedAt: asString(data.reviewedAt) || null,
  };
}

function availabilityPayload(window: AvailabilityWindow): Record<string, unknown> {
  return {
    employeeId: window.employeeId,
    kind: window.kind,
    weekday: window.kind === "recurring" && window.weekday !== null ? window.weekday : -1,
    date: window.kind === "date" && window.date ? window.date : "",
    startTime: window.startTime,
    endTime: window.endTime,
    available: window.available,
    note: window.note ?? "",
    updatedAt: window.updatedAt,
  };
}

function timeOffPayload(request: TimeOffRequest): Record<string, unknown> {
  return {
    employeeId: request.employeeId,
    startDate: request.startDate,
    endDate: request.endDate,
    startTime: request.startTime ?? "",
    endTime: request.endTime ?? "",
    reason: request.reason ?? "",
    status: request.status,
    reviewNote: request.reviewNote ?? "",
    createdAt: request.createdAt,
    reviewedAt: request.reviewedAt ?? "",
  };
}

async function readStaffing(
  companyId: string,
  employeeId?: string,
): Promise<{ availability: AvailabilityWindow[]; timeOff: TimeOffRequest[] }> {
  const empty = { availability: [] as AvailabilityWindow[], timeOff: [] as TimeOffRequest[] };
  if (!canUseFirestore()) return empty;
  try {
    const db = getFirebaseFirestore();
    const availabilityQuery = employeeId
      ? query(collection(db, "companies", companyId, "availability"), where("employeeId", "==", employeeId))
      : collection(db, "companies", companyId, "availability");
    const timeOffQuery = employeeId
      ? query(collection(db, "companies", companyId, "timeOff"), where("employeeId", "==", employeeId))
      : collection(db, "companies", companyId, "timeOff");
    const [availabilitySnap, timeOffSnap] = await Promise.all([
      getDocs(availabilityQuery),
      getDocs(timeOffQuery),
    ]);
    return {
      availability: availabilitySnap.docs
        .map((item) => availabilityFromDoc(item.id, asRecord(item.data())))
        .filter((item): item is AvailabilityWindow => Boolean(item)),
      timeOff: timeOffSnap.docs
        .map((item) => timeOffFromDoc(item.id, asRecord(item.data())))
        .filter((item): item is TimeOffRequest => Boolean(item)),
    };
  } catch (error) {
    failRead(error);
  }
}

export async function saveAvailabilityRemote(companyId: string, window: AvailabilityWindow): Promise<void> {
  if (!canUseFirestore()) return;
  await setDoc(
    doc(getFirebaseFirestore(), "companies", companyId, "availability", window.id),
    availabilityPayload(window),
  );
}

export async function deleteAvailabilityRemote(companyId: string, windowId: string): Promise<void> {
  if (!canUseFirestore()) return;
  await deleteDoc(doc(getFirebaseFirestore(), "companies", companyId, "availability", windowId));
}

export async function saveTimeOffRemote(companyId: string, request: TimeOffRequest): Promise<void> {
  if (!canUseFirestore()) return;
  await setDoc(
    doc(getFirebaseFirestore(), "companies", companyId, "timeOff", request.id),
    timeOffPayload(request),
  );
}

export async function deleteTimeOffRemote(companyId: string, requestId: string): Promise<void> {
  if (!canUseFirestore()) return;
  await deleteDoc(doc(getFirebaseFirestore(), "companies", companyId, "timeOff", requestId));
}

function asTemplates(value: unknown): ShiftTemplate[] {
  if (!Array.isArray(value)) return [];
  return clone(value) as ShiftTemplate[];
}

function profileIsLegacy(data: Record<string, unknown>): boolean {
  return (
    "employees" in data ||
    "signups" in data ||
    "hours" in data ||
    "shifts" in data ||
    !joinCodeIsCurrent(
      asString(data.joinCode),
      typeof data.joinCodeExpiresAt === "number" ? data.joinCodeExpiresAt : null,
    )
  );
}

export type ManagerLoad = {
  company: Company;
  legacy: boolean;
};

type AssignmentRecord = { shiftId: string; employeeId: string; confirmed: boolean };

function assignmentFromDoc(value: unknown): AssignmentRecord[] {
  const data = asRecord(value);
  const shiftId = asString(data.shiftId);
  const employeeId = asString(data.employeeId);
  if (!shiftId || !employeeId) return [];
  return [{ shiftId, employeeId, confirmed: asString(data.confirmedAt) !== "" }];
}

function applyAssignmentDocs(shifts: Shift[], assignments: AssignmentRecord[]): Shift[] {
  const byShift = new Map<string, AssignmentRecord[]>();
  for (const item of assignments) {
    const list = byShift.get(item.shiftId) ?? [];
    if (!list.some((saved) => saved.employeeId === item.employeeId)) list.push(item);
    byShift.set(item.shiftId, list);
  }
  if (byShift.size === 0) return shifts;
  return shifts.map((shift) => {
    const saved = byShift.get(shift.id);
    if (!saved) return shift;
    return {
      ...shift,
      assigneeIds: saved.map((item) => item.employeeId),
      confirmedAssigneeIds: saved.filter((item) => item.confirmed).map((item) => item.employeeId),
    };
  });
}

async function readAssignments(
  companyId: string,
): Promise<AssignmentRecord[]> {
  try {
    const snap = await getDocs(
      collection(getFirebaseFirestore(), "companies", companyId, "assignments"),
    );
    return snap.docs.flatMap((item) => assignmentFromDoc(item.data()));
  } catch (error) {
    failRead(error);
  }
}

function companyFromParts(input: {
  companyId: string;
  profile: Record<string, unknown> | null;
  schedule: Record<string, unknown> | null;
  roster: User[];
  signups: ShiftSignup[];
  hours: HoursEntry[];
  draftShifts?: Shift[];
  availability?: AvailabilityWindow[];
  timeOff?: TimeOffRequest[];
  legacyEmployees?: User[];
  assignments?: AssignmentRecord[];
}): Company {
  const profile = input.profile ?? {};
  const schedule = input.schedule ?? {};
  const employees = input.roster.length > 0 ? input.roster : (input.legacyEmployees ?? []);
  return {
    id: input.companyId,
    ownerId: asString(profile.ownerId),
    joinCode: asString(profile.joinCode),
    joinCodeExpiresAt: isoFromMillis(profile.joinCodeExpiresAt),
    companyName: asString(schedule.companyName, asString(profile.companyName, "Your team")),
    managerName: asString(profile.managerName),
    email: asString(profile.email),
    employeeCount:
      typeof profile.employeeCount === "number" ? profile.employeeCount : employees.length,
    shiftTemplates: asTemplates(schedule.shiftTemplates ?? profile.shiftTemplates),
    employees,
    shifts: applyAssignmentDocs(
      // Saved assignments are added after this, so finished shifts keep who worked them.
      withoutDeparted(
        mergeRota(asShifts(schedule.shifts ?? profile.shifts), input.draftShifts ?? []),
        employees,
      ),
      input.assignments ?? [],
    ),
    signups: input.signups,
    hours: input.hours,
    availability: input.availability ?? [],
    timeOff: input.timeOff ?? [],
    setupCompletedAt: asString(profile.setupCompletedAt, new Date().toISOString()),
    ...(asString(profile.timezone) ? { timezone: asString(profile.timezone) } : {}),
    ...(asString(profile.venueType) ? { venueType: asString(profile.venueType) } : {}),
  };
}

export async function loadManagerCompanyRemote(
  companyId: string | null | undefined,
): Promise<ManagerLoad | null> {
  if (!companyId || !canUseFirestore()) return null;
  const db = getFirebaseFirestore();
  try {
    const profileSnap = await getDoc(doc(db, "companies", companyId));
    if (!profileSnap.exists()) return null;
    const profile = asRecord(profileSnap.data());
    if (asString(profile.ownerId) === "") return null;

    let scheduleSnap: Awaited<ReturnType<typeof getDoc>> | null = null;
    let rosterSnap: Awaited<ReturnType<typeof getDocs>> | null = null;
    let signupSnap: Awaited<ReturnType<typeof getDocs>> | null = null;
    let hoursSnap: Awaited<ReturnType<typeof getDocs>> | null = null;
    let directorySnap: Awaited<ReturnType<typeof getDocs>> | null = null;
    try {
      [scheduleSnap, rosterSnap, signupSnap, hoursSnap, directorySnap] = await Promise.all([
        getDoc(doc(db, "companies", companyId, "published", "schedule")),
        getDocs(collection(db, "companies", companyId, "roster")),
        getDocs(collection(db, "companies", companyId, "signups")),
        getDocs(collection(db, "companies", companyId, "hours")),
        getDocs(collection(db, "companies", companyId, "directory")),
      ]);
    } catch (error) {
      // Membership may not exist yet. The owner can still read the company document.
      // A network failure is not an empty team.
      if (!isPermissionDenied(error)) failRead(error);
    }

    const emails = new Map<string, string>();
    directorySnap?.forEach((item) => {
      const email = asRecord(item.data()).email;
      if (typeof email === "string") emails.set(item.id, email);
    });

    const roster = (rosterSnap?.docs ?? []).map((item) =>
      userFromRoster(asRecord(item.data()), emails.get(item.id) ?? ""),
    );
    const legacyEmployees = Array.isArray(profile.employees)
      ? (clone(profile.employees) as User[])
      : [];
    let draftShifts: Shift[] = [];
    try {
      const draftSnap = await getDoc(doc(db, "companies", companyId, "drafts", "rota"));
      if (draftSnap.exists()) {
        draftShifts = asShifts(asRecord(draftSnap.data()).shifts);
      }
    } catch (error) {
      // A missing membership can hide drafts. A failed read must not look like an empty rota.
      if (!isPermissionDenied(error) || scheduleSnap || rosterSnap) failRead(error);
    }

    let staffing = { availability: [] as AvailabilityWindow[], timeOff: [] as TimeOffRequest[] };
    let assignments: AssignmentRecord[] = [];
    try {
      staffing = await readStaffing(companyId);
      assignments = await readAssignments(companyId);
    } catch (error) {
      const teamWasRead = Boolean(scheduleSnap || rosterSnap || signupSnap || hoursSnap || directorySnap);
      if (teamWasRead || !deniedOnly(error)) throw error;
    }
    return {
      legacy: profileIsLegacy(profile) || !scheduleSnap?.exists(),
      company: companyFromParts({
        companyId,
        profile,
        schedule: scheduleSnap?.exists() ? asRecord(scheduleSnap.data()) : null,
        roster,
        legacyEmployees,
        draftShifts,
        availability: staffing.availability,
        timeOff: staffing.timeOff,
        signups: (signupSnap?.docs ?? []).map((item) =>
          signupFromDoc(item.id, asRecord(item.data())),
        ),
        hours: (hoursSnap?.docs ?? []).map((item) => hoursFromDoc(item.id, asRecord(item.data()))),
        assignments,
      }),
    };
  } catch (error) {
    failRead(error);
  }
}

export async function loadEmployeeCompanyRemote(
  companyId: string,
  employeeId: string,
): Promise<Company | null> {
  if (!canUseFirestore()) return null;
  const db = getFirebaseFirestore();
  try {
    const scheduleSnap = await getDoc(doc(db, "companies", companyId, "published", "schedule"));
    const [rosterSnap, signupSnap, hoursSnap, directorySnap] = await Promise.all([
      getDocs(collection(db, "companies", companyId, "roster")),
      getDocs(collection(db, "companies", companyId, "signups")),
      getDocs(
        query(
          collection(db, "companies", companyId, "hours"),
          where("employeeId", "==", employeeId),
        ),
      ),
      getDoc(doc(db, "companies", companyId, "directory", employeeId)),
    ]);

    const ownEmail =
      directorySnap && directorySnap.exists() && typeof directorySnap.data().email === "string"
        ? directorySnap.data().email
        : "";
    const roster = rosterSnap.docs.map((item) =>
      userFromRoster(asRecord(item.data()), item.id === employeeId ? ownEmail : ""),
    );

    const staffing = await readStaffing(companyId, employeeId);
    return companyFromParts({
      companyId,
      profile: null,
      schedule: scheduleSnap.exists() ? asRecord(scheduleSnap.data()) : { companyName: "Your team" },
      roster,
      signups: signupSnap.docs.map((item) => signupFromDoc(item.id, asRecord(item.data()))),
      hours: hoursSnap.docs.map((item) => hoursFromDoc(item.id, asRecord(item.data()))),
      availability: staffing.availability,
      timeOff: staffing.timeOff,
      assignments: await readAssignments(companyId),
    });
  } catch (error) {
    failRead(error);
  }
}

function privateDoc(company: Company): Record<string, unknown> {
  const payload = privateCompanyPayload(company);
  const count = Math.trunc(company.employeeCount);
  payload.employeeCount = Math.min(500, Math.max(1, Number.isFinite(count) && count > 0 ? count : 1));
  return clone(payload);
}

export async function createManagerWorkspaceRemote(
  company: Company,
  authEmail?: string | null,
): Promise<void> {
  if (!canUseFirestore()) return;
  const db = getFirebaseFirestore();
  const batch = writeBatch(db);
  const code = normalizeJoinCode(company.joinCode);
  batch.set(doc(db, "companies", company.id), privateDoc(company));
  batch.set(doc(db, "memberships", company.ownerId), {
    userId: company.ownerId,
    companyId: company.id,
    employeeId: `${company.id}_${company.ownerId}`,
    role: "ADMIN",
  });
  batch.set(
    doc(db, "companies", company.id, "published", "schedule"),
    clone(publishedSchedulePayload(company)),
  );
  batch.set(doc(db, "owners", company.ownerId), { companyId: company.id });
  const emailKey = normalizeEmail(authEmail ?? company.email);
  if (emailKey && emailKey === normalizeEmail(company.email)) {
    batch.set(doc(db, "emails", emailKey), { companyId: company.id });
  }
  batch.set(doc(db, "joinCodes", code), {
    companyId: company.id,
    expiresAt: Date.parse(company.joinCodeExpiresAt ?? ""),
  });
  await batch.commit();
  await writeRoster(company);
  await syncShiftOpeningsRemote(
    company.id,
    bookableShifts(company),
    company.signups,
    company.timezone,
  );
  await saveDraftRotaRemote(company);
}

export async function ensureOwnerMembershipRemote(company: Company): Promise<void> {
  if (!canUseFirestore()) return;
  const db = getFirebaseFirestore();
  await setDoc(doc(db, "memberships", company.ownerId), {
    userId: company.ownerId,
    companyId: company.id,
    employeeId: `${company.id}_${company.ownerId}`,
    role: "ADMIN",
  });
}

export async function migrateManagerWorkspaceRemote(
  company: Company,
  previousJoinCode: string | null,
): Promise<void> {
  if (!canUseFirestore()) return;
  const db = getFirebaseFirestore();
  const code = normalizeJoinCode(company.joinCode);
  const previous = previousJoinCode ? normalizeJoinCode(previousJoinCode) : "";
  const batch = writeBatch(db);
  batch.set(doc(db, "companies", company.id), privateDoc(company));
  batch.set(
    doc(db, "companies", company.id, "published", "schedule"),
    clone(publishedSchedulePayload(company)),
  );
  await batch.commit();
  try {
    await setDoc(doc(db, "joinCodes", code), {
      companyId: company.id,
      expiresAt: Date.parse(company.joinCodeExpiresAt ?? ""),
    });
  } catch {
    // Join codes are create-only. A denied write means this code is already published.
  }
  await writeRoster(company);
  await writeDirectory(company);
  if (previous && previous !== code) {
    try {
      await deleteDoc(doc(db, "joinCodes", previous));
    } catch {
      // A missing or already removed code should not block the new one.
    }
  }
  await syncShiftOpeningsRemote(
    company.id,
    bookableShifts(company),
    company.signups,
    company.timezone,
  );
  await saveDraftRotaRemote(company);
}

/** A finished shift can no longer be booked, so its opening does not need another write. */
function bookableShifts(company: Company): Shift[] {
  const now = new Date();
  return company.shifts.filter(
    (shift) => shift.status !== "draft" && !isPastShift(shift, now, company.timezone),
  );
}

async function saveDraftRotaRemote(company: Company, failOnError = false): Promise<void> {
  if (!canUseFirestore()) return;
  try {
    await setDoc(
      doc(getFirebaseFirestore(), "companies", company.id, "drafts", "rota"),
      clone(draftRotaPayload(company)),
    );
  } catch (error) {
    if (failOnError) throw error;
  }
}

async function writeRoster(company: Company): Promise<void> {
  const db = getFirebaseFirestore();
  await Promise.all(
    company.employees.map(async (employee) => {
      const payload = rosterPayload(employee, company.id);
      if (!payload || payload.id !== employee.id) return;
      await setDoc(doc(db, "companies", company.id, "roster", employee.id), payload);
    }),
  );
}

async function writeDirectory(company: Company): Promise<void> {
  const db = getFirebaseFirestore();
  await Promise.all(
    company.employees.map(async (employee) => {
      const email = normalizeEmail(employee.email);
      if (!email.includes("@") || employee.role === "ADMIN") return;
      try {
        await setDoc(doc(db, "companies", company.id, "directory", employee.id), { email });
      } catch {
        // Placeholder addresses are not login emails and may be rejected.
      }
    }),
  );
}

export async function updatePublishedScheduleRemote(company: Company): Promise<void> {
  if (!canUseFirestore()) return;
  await setDoc(
    doc(getFirebaseFirestore(), "companies", company.id, "published", "schedule"),
    clone(publishedSchedulePayload(company)),
  );
  await syncShiftOpeningsRemote(
    company.id,
    bookableShifts(company),
    company.signups,
    company.timezone,
    { fail: true },
  );
  await saveDraftRotaRemote(company, true);
}

export class JoinFailed extends Error {
  constructor(message: string) {
    super(message);
    this.name = "JoinFailed";
  }
}

const COMPANY_COLLECTIONS = [
  "assignments",
  "signups",
  "claims",
  "openings",
  "hours",
  "availability",
  "timeOff",
  "directory",
  "roster",
] as const;

async function deleteRefs(refs: ReturnType<typeof doc>[]): Promise<void> {
  for (let index = 0; index < refs.length; index += 25) {
    await Promise.all(refs.slice(index, index + 25).map((ref) => deleteDoc(ref)));
  }
}

async function deleteIfPresent(ref: ReturnType<typeof doc>): Promise<void> {
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) await deleteDoc(ref);
  } catch {
    // Unreadable or already removed. Nothing left to delete here.
  }
}

/**
 * Removes a company the signed-in owner manages.
 * Order matters: the company is marked as closing, its records are removed
 * while the owner is still its manager, then the company, then the owner's
 * own sign-in links. Employees clear their own links on their next sign-in.
 */
export async function deleteCompanyRemote(input: {
  companyId: string;
  ownerId: string;
  joinCode: string;
  authEmail: string | null | undefined;
}): Promise<void> {
  if (!canUseFirestore()) return;
  const db = getFirebaseFirestore();
  const companyRef = doc(db, "companies", input.companyId);
  await updateDoc(companyRef, { closingAt: Date.now() });

  // End everyone's access here. People who never open Zoreva again would keep a stale link.
  const team = await getDocs(collection(db, "companies", input.companyId, "roster"));
  await deleteRefs(
    team.docs.flatMap((item) => {
      const uid = accountIdForEmployee(item.id, input.companyId);
      return uid ? [doc(db, "joinReceipts", uid), doc(db, "memberships", uid)] : [];
    }),
  );

  for (const name of COMPANY_COLLECTIONS) {
    const snap = await getDocs(collection(db, "companies", input.companyId, name));
    await deleteRefs(snap.docs.map((item) => item.ref));
  }
  await deleteIfPresent(doc(db, "companies", input.companyId, "published", "schedule"));
  await deleteIfPresent(doc(db, "companies", input.companyId, "drafts", "rota"));

  const code = normalizeJoinCode(input.joinCode);
  if (code.length >= 10) {
    try {
      await deleteDoc(doc(db, "joinCodes", code));
    } catch {
      // An expired or already removed code cannot be used to join anyway.
    }
  }

  await deleteDoc(companyRef);
  await clearClosedCompanyLinksRemote(input.ownerId, input.authEmail);
}

/**
 * Deletes this account's sign-in links that point at a company that no longer exists.
 * Rules refuse each delete while the company still exists.
 * Returns true when the account has no membership left.
 */
export async function clearClosedCompanyLinksRemote(
  userId: string,
  authEmail: string | null | undefined,
): Promise<boolean> {
  if (!canUseFirestore() || !userId) return false;
  const db = getFirebaseFirestore();
  const attempts: Array<ReturnType<typeof doc>> = [
    doc(db, "owners", userId),
    doc(db, "joinReceipts", userId),
  ];
  const email = normalizeEmail(authEmail);
  if (email.includes("@")) attempts.push(doc(db, "emails", email));
  for (const ref of attempts) {
    try {
      await deleteDoc(ref);
    } catch {
      // Missing, or the company still exists.
    }
  }
  try {
    await deleteDoc(doc(db, "memberships", userId));
  } catch {
    // Missing, or the company still exists.
  }
  try {
    return (await loadMembershipRemote(userId)) === null;
  } catch (error) {
    if (error instanceof CompanyReadError) return false;
    throw error;
  }
}

export async function companyClosedForEmployeeRemote(companyId: string): Promise<boolean> {
  if (!canUseFirestore()) return false;
  try {
    const snap = await getDoc(
      doc(getFirebaseFirestore(), "companies", companyId, "published", "schedule"),
    );
    return !snap.exists();
  } catch (error) {
    failRead(error);
  }
}

async function readForJoin<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof CompanyReadError) throw new JoinFailed(error.message);
    throw error;
  }
}

export async function joinCompanyRemote(input: {
  userId: string;
  code: string;
  name: string;
  email: string;
}): Promise<{ companyId: string; employeeId: string }> {
  if (!canUseFirestore()) {
    throw new JoinFailed("Firebase is not configured.");
  }
  const code = normalizeJoinCode(input.code);
  if (code.length < 10) {
    throw new JoinFailed("Enter the 10-character code from your manager.");
  }

  await clearClosedCompanyLinksRemote(input.userId, input.email);
  const owned = await readForJoin(() => loadCompanyIdForOwnerRemote(input.userId));
  if (owned) {
    throw new JoinFailed(
      "This Google account manages a company. Sign out and use a different account to join as an employee.",
    );
  }

  const existing = await readForJoin(() => loadMembershipRemote(input.userId));
  if (existing?.role === "ADMIN") {
    throw new JoinFailed(
      "This Google account manages a company. Sign out and use a different account to join as an employee.",
    );
  }
  if (existing?.role === "EMPLOYEE") {
    throw new JoinFailed("This account already joined a company.");
  }

  const companyId = await readForJoin(() => loadCompanyIdForJoinCodeRemote(code));
  if (!companyId) {
    throw new JoinFailed(
      "That code was not found. Ask your manager for the current code or invite link.",
    );
  }

  const db = getFirebaseFirestore();
  const employeeId = `${companyId}_${input.userId}`;
  const batch = writeBatch(db);
  batch.set(doc(db, "memberships", input.userId), {
    userId: input.userId,
    companyId,
    employeeId,
    role: "EMPLOYEE",
  });
  batch.set(doc(db, "joinReceipts", input.userId), {
    companyId,
    code,
    createdAt: Date.now(),
  });
  // Merging keeps the areas the manager set for someone who left and joins again.
  batch.set(
    doc(db, "companies", companyId, "roster", employeeId),
    {
      id: employeeId,
      name: input.name.trim().slice(0, 80) || "Employee",
      role: "EMPLOYEE",
      companyId,
      createdAt: new Date().toISOString(),
      leftAt: deleteField(),
    },
    { merge: true },
  );
  try {
    await batch.commit();
  } catch (error) {
    if (isPermissionDenied(error)) {
      throw new JoinFailed(
        "That code was not found. Ask your manager for the current code or invite link.",
      );
    }
    throw new JoinFailed("Could not join right now. Check your connection and try again.");
  }

  const email = normalizeEmail(input.email);
  if (email.includes("@")) {
    try {
      await setDoc(doc(db, "companies", companyId, "directory", employeeId), { email });
    } catch {
      // The membership is already saved. A directory mismatch should not undo the join.
    }
  }

  return { companyId, employeeId };
}

async function refsForEmployee(companyId: string, name: string, employeeId: string) {
  const snap = await getDocs(
    query(
      collection(getFirebaseFirestore(), "companies", companyId, name),
      where("employeeId", "==", employeeId),
    ),
  );
  return snap.docs;
}

/** Shifts that have not finished. Their spots must open up again when someone leaves. */
async function stillRunning(companyId: string, shiftIds: string[]): Promise<Set<string>> {
  const db = getFirebaseFirestore();
  const running = new Set<string>();
  await Promise.all(
    [...new Set(shiftIds)].map(async (shiftId) => {
      const snap = await getDoc(doc(db, "companies", companyId, "openings", shiftId));
      const opening = readOpening(shiftId, snap.exists() ? asRecord(snap.data()) : null);
      if (opening && opening.endAt > Date.now()) running.add(shiftId);
    }),
  );
  return running;
}

/**
 * The manager removes someone. Access ends first and the team code changes in the
 * same write, so the person cannot book or rejoin while their records are erased.
 * The roster entry stays until finishRemovalRemote, so a failed removal can be repeated.
 */
export async function removeEmployeeRemote(input: {
  companyId: string;
  employeeId: string;
  alreadyLeft: boolean;
  joinCode: { current: string; next: string; nextExpiresAt: number };
}): Promise<void> {
  if (!canUseFirestore()) return;
  const db = getFirebaseFirestore();
  const { companyId, employeeId } = input;
  const uid = accountIdForEmployee(employeeId, companyId);

  if (!input.alreadyLeft) {
    const batch = writeBatch(db);
    if (uid) {
      batch.delete(doc(db, "memberships", uid));
      batch.delete(doc(db, "joinReceipts", uid));
    }
    batch.update(doc(db, "companies", companyId, "roster", employeeId), {
      leftAt: new Date().toISOString(),
    });
    batch.update(doc(db, "companies", companyId), {
      joinCode: input.joinCode.next,
      joinCodeExpiresAt: input.joinCode.nextExpiresAt,
    });
    batch.set(doc(db, "joinCodes", input.joinCode.next), {
      companyId,
      expiresAt: input.joinCode.nextExpiresAt,
    });
    const current = normalizeJoinCode(input.joinCode.current);
    if (current.length >= 10) batch.delete(doc(db, "joinCodes", current));
    await batch.commit();
  }

  const chosen = (await refsForEmployee(companyId, "signups", employeeId)).map((item) =>
    signupFromDoc(item.id, asRecord(item.data())),
  );
  const running = await stillRunning(companyId, chosen.map((signup) => signup.shiftId));
  for (const signup of chosen) {
    if (!running.has(signup.shiftId)) continue;
    const released = await removeSignupRemote(companyId, signup);
    if (!released.ok) throw new Error(released.reason);
  }
  for (const name of ["signups", "assignments", "hours", "availability", "timeOff"]) {
    await deleteRefs((await refsForEmployee(companyId, name, employeeId)).map((item) => item.ref));
  }
  await deleteRefs([
    doc(db, "companies", companyId, "claims", employeeId),
    doc(db, "companies", companyId, "directory", employeeId),
  ]);
}

export async function finishRemovalRemote(companyId: string, employeeId: string): Promise<void> {
  if (!canUseFirestore()) return;
  await deleteDoc(doc(getFirebaseFirestore(), "companies", companyId, "roster", employeeId));
}

/**
 * Someone leaves by themselves. Their upcoming shifts open up again and their
 * availability, time off and email are erased. Hours they sent stay with the manager.
 */
export async function leaveCompanyRemote(
  userId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!canUseFirestore()) return { ok: true };
  const db = getFirebaseFirestore();
  try {
    const membership = await loadMembershipRemote(userId);
    if (!membership) return { ok: true };
    if (membership.role !== "EMPLOYEE") {
      return { ok: false, reason: "Delete your company first. Your account manages it." };
    }
    const { companyId, employeeId } = membership;
    const [signups, assignments, availability, timeOff] = await Promise.all(
      ["signups", "assignments", "availability", "timeOff"].map((name) =>
        refsForEmployee(companyId, name, employeeId),
      ),
    );
    const shiftOf = (item: (typeof signups)[number]) => asString(asRecord(item.data()).shiftId);
    const running = await stillRunning(companyId, [...signups, ...assignments].map(shiftOf));

    for (const signup of signups) {
      if (!running.has(shiftOf(signup))) continue;
      const left = await cancelShiftRemote(companyId, employeeId, shiftOf(signup), signup.id);
      if (!left.ok) return { ok: false, reason: left.reason };
    }
    await deleteRefs(availability.map((item) => item.ref));

    const company = (...path: string[]) => doc(db, "companies", companyId, ...path);
    const [claim, directory, roster] = await Promise.all([
      getDoc(company("claims", employeeId)),
      getDoc(company("directory", employeeId)),
      getDoc(company("roster", employeeId)),
    ]);
    // Everything here depends on the membership, so it goes together with it.
    const batch = writeBatch(db);
    for (const item of assignments) if (running.has(shiftOf(item))) batch.delete(item.ref);
    for (const item of timeOff) batch.delete(item.ref);
    if (claim.exists()) batch.delete(claim.ref);
    if (directory.exists()) batch.delete(directory.ref);
    if (roster.exists()) batch.update(roster.ref, { leftAt: new Date().toISOString() });
    batch.delete(doc(db, "joinReceipts", userId));
    batch.delete(doc(db, "memberships", userId));
    await batch.commit();
    return { ok: true };
  } catch {
    return {
      ok: false,
      reason: "Could not remove your data. Check your connection and try again.",
    };
  }
}

/** Tells an open page that the manager ended this person's access. */
export function watchMembership(userId: string, onGone: () => void): Unsubscribe | null {
  if (!canUseFirestore()) return null;
  return onSnapshot(
    doc(getFirebaseFirestore(), "memberships", userId),
    (snap) => {
      if (!snap.exists() && !snap.metadata.fromCache) onGone();
    },
    () => {},
  );
}

export async function updateRosterNameRemote(
  companyId: string,
  employeeId: string,
  name: string,
): Promise<void> {
  if (!canUseFirestore()) return;
  await updateDoc(doc(getFirebaseFirestore(), "companies", companyId, "roster", employeeId), {
    name,
  });
}

export async function updateRosterAreasRemote(
  companyId: string,
  employeeId: string,
  areas: string[],
): Promise<void> {
  if (!canUseFirestore()) return;
  await updateDoc(doc(getFirebaseFirestore(), "companies", companyId, "roster", employeeId), {
    areas,
  });
}

function remoteBookingError(error: unknown): { ok: false; reason: string } {
  const code =
    typeof error === "object" && error !== null && "code" in error
      ? String((error as { code?: string }).code)
      : "";
  if (
    code === "permission-denied" ||
    code === "aborted" ||
    code === "failed-precondition" ||
    code === "already-exists"
  ) {
    return {
      ok: false,
      reason: "This shift changed while you were booking. Look at the latest spots and try again.",
    };
  }
  return {
    ok: false,
    reason: "Could not save the shift. Check your connection and try again.",
  };
}

function asBookedSignup(id: string, data: Record<string, unknown>): BookedSignup {
  const signup = signupFromDoc(id, data);
  return {
    id: signup.id,
    shiftId: signup.shiftId,
    employeeId: signup.employeeId,
    status: signup.status,
    selectedAt: stamp(signup.selectedAt),
    confirmedAt: typeof signup.confirmedAt === "string" ? signup.confirmedAt : null,
  };
}

export async function syncShiftOpeningsRemote(
  companyId: string,
  shifts: Shift[],
  signups: { shiftId: string }[] = [],
  timeZone: string = DEFAULT_BUSINESS_TIMEZONE,
  options?: { fail?: boolean },
): Promise<void> {
  if (!canUseFirestore() || shifts.length === 0) return;
  const db = getFirebaseFirestore();
  try {
    for (const shift of shifts) {
      if (!/^\d{2}:\d{2}$/.test(shift.startTime) || !/^\d{2}:\d{2}$/.test(shift.endTime)) {
        continue;
      }
      const ref = doc(db, "companies", companyId, "openings", shift.id);
      const knownTaken = signups.filter((signup) => signup.shiftId === shift.id).length;
      await runTransaction(db, async (transaction) => {
        const snap = await transaction.get(ref);
        if (!snap.exists()) {
          transaction.set(ref, openingWrite(openingFromShift(shift, knownTaken, timeZone), ""));
          return;
        }
        const current = readOpening(shift.id, asRecord(snap.data()));
        const opening = openingFromShift(shift, current?.taken ?? 0, timeZone);
        const sameClock =
          current?.date === opening.date &&
          current.startTime === opening.startTime &&
          current.endTime === opening.endTime;
        transaction.update(ref, {
          slots: opening.slots,
          area: opening.area ?? "",
          date: opening.date,
          startTime: opening.startTime,
          endTime: opening.endTime,
          endAt: sameClock && current ? current.endAt : opening.endAt,
          ...(sameClock ? {} : { timeZone: opening.timeZone ?? timeZone }),
          ...(opening.startMin !== undefined && opening.endMin !== undefined
            ? { startMin: opening.startMin, endMin: opening.endMin }
            : {}),
        });
      });
    }
  } catch (error) {
    if (options?.fail) throw error;
  }
}

function readClaimBookings(data: Record<string, unknown> | null): HeldShift[] | null {
  if (!data) return [];
  if (!Array.isArray(data.bookings)) return null;
  const bookings: HeldShift[] = [];
  for (const item of data.bookings) {
    const record = asRecord(item);
    const shiftId = asString(record.shiftId);
    const date = asString(record.date);
    const startTime = asString(record.startTime);
    const endTime = asString(record.endTime);
    if (!shiftId || !date || !startTime || !endTime) return null;
    const startMin = record.startMin;
    const endMin = record.endMin;
    bookings.push({
      shiftId,
      date,
      startTime,
      endTime,
      ...(typeof startMin === "number" &&
      typeof endMin === "number" &&
      Number.isInteger(startMin) &&
      Number.isInteger(endMin)
        ? { startMin, endMin }
        : {}),
    });
  }
  return bookings;
}

function ownsSignup(data: Record<string, unknown>, employeeId: string, shiftId: string): boolean {
  return asString(data.employeeId) === employeeId && asString(data.shiftId) === shiftId;
}

/**
 * A claim holds at most 12 bookings and nothing else removes finished ones, so
 * without this a person could never take a 13th shift.
 */
async function releaseFinishedClaims(companyId: string, employeeId: string): Promise<void> {
  const db = getFirebaseFirestore();
  const claimRef = doc(db, "companies", companyId, "claims", employeeId);
  try {
    const first = await getDoc(claimRef);
    const held = readClaimBookings(first.exists() ? asRecord(first.data()) : null) ?? [];
    if (held.length < MAX_CLAIMED_SHIFTS) return;
    for (const booking of held) {
      const openingSnap = await getDoc(doc(db, "companies", companyId, "openings", booking.shiftId));
      const opening = readOpening(
        booking.shiftId,
        openingSnap.exists() ? asRecord(openingSnap.data()) : null,
      );
      if (!opening || opening.endAt > Date.now()) continue;
      await runTransaction(db, async (transaction) => {
        const snap = await transaction.get(claimRef);
        const bookings = snap.exists() ? asRecord(snap.data()).bookings : null;
        if (!Array.isArray(bookings)) return;
        const next = bookings.filter((item) => asString(asRecord(item).shiftId) !== booking.shiftId);
        if (next.length !== bookings.length) {
          transaction.set(claimRef, { employeeId, bookings: next });
        }
      });
    }
  } catch {
    // The booking that follows still reports the limit if nothing could be released.
  }
}

export async function assignEmployeeRemote(
  companyId: string,
  employeeId: string,
  shiftId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!canUseFirestore()) return { ok: false, reason: "Could not save that assignment." };
  const assignmentId = signupDocumentId(employeeId, shiftId);
  if (!assignmentId) return { ok: false, reason: "Choose a person from your team." };
  const db = getFirebaseFirestore();
  await releaseFinishedClaims(companyId, employeeId);
  try {
    return await runTransaction(db, async (transaction) => {
      const openingRef = doc(db, "companies", companyId, "openings", shiftId);
      const claimRef = doc(db, "companies", companyId, "claims", employeeId);
      const assignmentRef = doc(db, "companies", companyId, "assignments", assignmentId);
      const openingSnap = await transaction.get(openingRef);
      const claimSnap = await transaction.get(claimRef);
      const assignmentSnap = await transaction.get(assignmentRef);
      const opening = readOpening(shiftId, openingSnap.exists() ? asRecord(openingSnap.data()) : null);
      if (opening && (opening.startMin === undefined || opening.endMin === undefined)) {
        const span = civilInterval(opening.date, opening.startTime, opening.endTime);
        if (span) {
          opening.startMin = span.start;
          opening.endMin = span.end;
          transaction.update(openingRef, { startMin: span.start, endMin: span.end });
        }
      }
      const claimed = readClaimBookings(claimSnap.exists() ? asRecord(claimSnap.data()) : null);
      if (!claimed) {
        return { ok: false as const, reason: "Could not check that person's other shifts. Try again." };
      }
      const decision = decideAssignment({
        companyId,
        memberCompanyId: companyId,
        employeeId,
        now: Date.now(),
        opening,
        held: claimed,
        alreadyAssigned:
          assignmentSnap.exists() || claimed.some((booking) => booking.shiftId === shiftId),
      });
      if (!decision.ok) return { ok: false as const, reason: decision.reason };
      if (decision.alreadyAssigned || !decision.booking) return { ok: true as const };
      transaction.set(claimRef, {
        employeeId,
        bookings: [...claimed, decision.booking],
      });
      transaction.set(assignmentRef, { employeeId, ...decision.booking });
      return { ok: true as const };
    });
  } catch {
    return {
      ok: false,
      reason: "That assignment conflicts with another shift, or it could not be saved. Look at the rota and try again.",
    };
  }
}

export async function releaseAssignmentRemote(
  companyId: string,
  employeeId: string,
  shiftId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!canUseFirestore()) return { ok: false, reason: "Could not remove that assignment." };
  const assignmentId = signupDocumentId(employeeId, shiftId);
  if (!assignmentId) return { ok: false, reason: "That shift is no longer available." };
  const db = getFirebaseFirestore();
  try {
    return await runTransaction(db, async (transaction) => {
      const claimRef = doc(db, "companies", companyId, "claims", employeeId);
      const assignmentRef = doc(db, "companies", companyId, "assignments", assignmentId);
      const claimSnap = await transaction.get(claimRef);
      const assignmentSnap = await transaction.get(assignmentRef);
      const claimed = readClaimBookings(claimSnap.exists() ? asRecord(claimSnap.data()) : null);
      if (!claimed) {
        return { ok: false as const, reason: "Could not update that assignment. Try again." };
      }
      const next = claimed.filter((booking) => booking.shiftId !== shiftId);
      if (!assignmentSnap.exists() && next.length === claimed.length) return { ok: true as const };
      if (assignmentSnap.exists()) transaction.delete(assignmentRef);
      if (claimSnap.exists() && next.length !== claimed.length) {
        transaction.set(claimRef, { employeeId, bookings: next });
      }
      return { ok: true as const };
    });
  } catch {
    return { ok: false, reason: "Could not remove that assignment. Try again." };
  }
}

export async function confirmAssignmentRemote(
  companyId: string,
  employeeId: string,
  shiftId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const assignmentId = signupDocumentId(employeeId, shiftId);
  if (!canUseFirestore() || !assignmentId) return remoteBookingError(new Error("offline"));
  const db = getFirebaseFirestore();
  const ref = doc(db, "companies", companyId, "assignments", assignmentId);
  try {
    return await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists()) {
        return { ok: false as const, reason: "You are no longer on this shift." };
      }
      if (!asString(asRecord(snap.data()).confirmedAt)) {
        transaction.update(ref, { confirmedAt: new Date().toISOString() });
      }
      return { ok: true as const };
    });
  } catch (error) {
    return remoteBookingError(error);
  }
}

/** The manager takes someone off a shift that person chose. */
export async function removeSignupRemote(
  companyId: string,
  signup: Pick<ShiftSignup, "id" | "employeeId" | "shiftId">,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!canUseFirestore()) return remoteBookingError(new Error("offline"));
  const db = getFirebaseFirestore();
  const { employeeId, shiftId } = signup;
  try {
    await runTransaction(db, async (transaction) => {
      const openingRef = doc(db, "companies", companyId, "openings", shiftId);
      const signupRef = doc(db, "companies", companyId, "signups", signup.id);
      const claimRef = doc(db, "companies", companyId, "claims", employeeId);
      const openingSnap = await transaction.get(openingRef);
      const signupSnap = await transaction.get(signupRef);
      const claimSnap = await transaction.get(claimRef);
      if (!signupSnap.exists()) return;
      const taken = asRecord(openingSnap.data()).taken;
      transaction.update(openingRef, {
        taken: typeof taken === "number" ? taken - 1 : 0,
        heldSignupId: signup.id,
      });
      transaction.delete(signupRef);
      const bookings = claimSnap.exists() ? asRecord(claimSnap.data()).bookings : null;
      if (!Array.isArray(bookings)) return;
      const next = bookings.filter((item) => asString(asRecord(item).shiftId) !== shiftId);
      if (next.length !== bookings.length) {
        transaction.set(claimRef, { employeeId, bookings: next });
      }
    });
    return { ok: true };
  } catch (error) {
    return remoteBookingError(error);
  }
}

/** Ends an opening so a page that is out of date cannot book a removed shift. */
export async function closeOpeningRemote(companyId: string, shiftId: string): Promise<boolean> {
  if (!canUseFirestore()) return true;
  try {
    const ref = doc(getFirebaseFirestore(), "companies", companyId, "openings", shiftId);
    const snap = await getDoc(ref);
    if (snap.exists()) await updateDoc(ref, { endAt: 1 });
    return true;
  } catch {
    return false;
  }
}

export async function bookShiftRemote(
  companyId: string,
  employeeId: string,
  shiftId: string,
  knownSignupIds: string[] = [],
): Promise<ShiftWriteResult> {
  if (!canUseFirestore()) {
    return remoteBookingError(new Error("offline"));
  }
  const signupId = signupDocumentId(employeeId, shiftId);
  if (!signupId) {
    return { ok: false, reason: "That shift is no longer available." };
  }
  if (knownSignupIds.length > MAX_TRACKED_SHIFTS) {
    return {
      ok: false,
      reason: "You have too many saved shifts to book another right now.",
    };
  }
  const db = getFirebaseFirestore();
  await releaseFinishedClaims(companyId, employeeId);
  try {
    return await runTransaction(db, async (transaction) => {
      const openingRef = doc(db, "companies", companyId, "openings", shiftId);
      const signupRef = doc(db, "companies", companyId, "signups", signupId);
      const claimRef = doc(db, "companies", companyId, "claims", employeeId);
      const extraIds = [...new Set(knownSignupIds)].filter((id) => id && id !== signupId);
      const openingSnap = await transaction.get(openingRef);
      const signupSnap = await transaction.get(signupRef);
      const claimSnap = await transaction.get(claimRef);
      const extraSnaps = [];
      for (const id of extraIds) {
        extraSnaps.push(await transaction.get(doc(db, "companies", companyId, "signups", id)));
      }
      if (signupSnap.exists()) {
        return {
          ok: true as const,
          alreadyBooked: true,
          signup: asBookedSignup(signupSnap.id, asRecord(signupSnap.data())),
        };
      }
      for (const extra of extraSnaps) {
        if (!extra.exists()) continue;
        const data = asRecord(extra.data());
        if (!ownsSignup(data, employeeId, shiftId)) continue;
        return {
          ok: true as const,
          alreadyBooked: true,
          signup: asBookedSignup(extra.id, data),
        };
      }

      const claimed = readClaimBookings(claimSnap.exists() ? asRecord(claimSnap.data()) : null);
      if (!claimed || claimed.some((booking) => booking.shiftId === shiftId)) {
        return {
          ok: false as const,
          reason: "Could not check your other shifts. Try again.",
        };
      }
      const held: HeldShift[] = [...claimed];
      for (const extra of extraSnaps) {
        if (!extra.exists()) continue;
        const data = asRecord(extra.data());
        if (asString(data.employeeId) !== employeeId) continue;
        const otherShiftId = asString(data.shiftId);
        if (!otherShiftId || otherShiftId === shiftId || held.some((booking) => booking.shiftId === otherShiftId)) {
          continue;
        }
        const otherSnap = await transaction.get(
          doc(db, "companies", companyId, "openings", otherShiftId),
        );
        const other = readOpening(otherShiftId, otherSnap.exists() ? asRecord(otherSnap.data()) : null);
        if (!other) {
          return { ok: false as const, reason: "Could not check your other shifts. Try again." };
        }
        held.push({
          shiftId: other.shiftId,
          date: other.date,
          startTime: other.startTime,
          endTime: other.endTime,
        });
      }

      const opening = readOpening(shiftId, openingSnap.exists() ? asRecord(openingSnap.data()) : null);
      const decision = decideBooking({
        companyId,
        memberCompanyId: companyId,
        employeeId,
        memberEmployeeId: employeeId,
        shiftId,
        now: Date.now(),
        opening,
        signupExists: false,
        held,
      });
      if (!decision.ok || !opening) {
        return {
          ok: false as const,
          reason: decision.ok ? "That shift is not open for booking yet." : decision.reason,
        };
      }

      const signup: BookedSignup = {
        id: decision.signupId,
        shiftId,
        employeeId,
        status: "SELECTED",
        selectedAt: decision.selectedAt,
        confirmedAt: null,
      };
      transaction.update(openingRef, {
        taken: decision.taken,
        heldSignupId: decision.signupId,
      });
      transaction.set(signupRef, {
        shiftId,
        employeeId,
        status: "SELECTED",
        selectedAt: decision.selectedAt,
        confirmedAt: null,
      });
      transaction.set(claimRef, {
        employeeId,
        bookings: [
          ...claimed,
          {
            shiftId: opening.shiftId,
            date: opening.date,
            startTime: opening.startTime,
            endTime: opening.endTime,
            ...(opening.startMin !== undefined && opening.endMin !== undefined
              ? { startMin: opening.startMin, endMin: opening.endMin }
              : {}),
          },
        ],
      });
      return { ok: true as const, alreadyBooked: false, signup };
    });
  } catch (error) {
    return remoteBookingError(error);
  }
}

export async function cancelShiftRemote(
  companyId: string,
  employeeId: string,
  shiftId: string,
  knownSignupId?: string | null,
): Promise<ShiftWriteResult> {
  if (!canUseFirestore()) return remoteBookingError(new Error("offline"));
  const signupId = signupDocumentId(employeeId, shiftId);
  if (!signupId) return { ok: false, reason: "That shift is no longer available." };
  const db = getFirebaseFirestore();
  try {
    return await runTransaction(db, async (transaction) => {
      const openingRef = doc(db, "companies", companyId, "openings", shiftId);
      const signupRef = doc(db, "companies", companyId, "signups", signupId);
      const claimRef = doc(db, "companies", companyId, "claims", employeeId);
      const knownRef =
        knownSignupId && knownSignupId !== signupId
          ? doc(db, "companies", companyId, "signups", knownSignupId)
          : null;
      const openingSnap = await transaction.get(openingRef);
      const signupSnap = await transaction.get(signupRef);
      const claimSnap = await transaction.get(claimRef);
      const knownSnap = knownRef ? await transaction.get(knownRef) : null;
      const match = signupSnap.exists()
        ? signupSnap
        : knownSnap?.exists() && ownsSignup(asRecord(knownSnap.data()), employeeId, shiftId)
          ? knownSnap
          : null;
      const opening = readOpening(shiftId, openingSnap.exists() ? asRecord(openingSnap.data()) : null);
      const decision = decideCancellation({
        companyId,
        memberCompanyId: companyId,
        employeeId,
        memberEmployeeId: employeeId,
        shiftId,
        now: Date.now(),
        opening,
        signupExists: Boolean(match),
      });
      if (!decision.ok) return { ok: false as const, reason: decision.reason };
      if (decision.alreadyCancelled || !match) {
        return { ok: true as const, alreadyCancelled: true, signup: null };
      }
      if (match.id === signupId) {
        const claimed = readClaimBookings(claimSnap.exists() ? asRecord(claimSnap.data()) : null);
        if (!claimed) {
          return { ok: false as const, reason: "Could not update that shift. Try again." };
        }
        const bookings = claimed.filter((booking) => booking.shiftId !== shiftId);
        if (bookings.length + 1 !== claimed.length) {
          return { ok: false as const, reason: "Could not update that shift. Try again." };
        }
        transaction.set(claimRef, { employeeId, bookings });
      }
      transaction.update(openingRef, {
        taken: decision.taken,
        heldSignupId: match.id,
      });
      transaction.delete(match.ref);
      return { ok: true as const, alreadyCancelled: false, signup: null };
    });
  } catch (error) {
    return remoteBookingError(error);
  }
}

export async function confirmShiftRemote(
  companyId: string,
  employeeId: string,
  shiftId: string,
  knownSignupId?: string | null,
): Promise<ShiftWriteResult> {
  if (!canUseFirestore()) return remoteBookingError(new Error("offline"));
  const signupId = signupDocumentId(employeeId, shiftId);
  if (!signupId) return { ok: false, reason: "That shift is no longer available." };
  const db = getFirebaseFirestore();
  try {
    return await runTransaction(db, async (transaction) => {
      const signupRef = doc(db, "companies", companyId, "signups", signupId);
      const knownRef =
        knownSignupId && knownSignupId !== signupId
          ? doc(db, "companies", companyId, "signups", knownSignupId)
          : null;
      const openingSnap = await transaction.get(doc(db, "companies", companyId, "openings", shiftId));
      const signupSnap = await transaction.get(signupRef);
      const knownSnap = knownRef ? await transaction.get(knownRef) : null;
      const match = signupSnap.exists()
        ? signupSnap
        : knownSnap?.exists() && ownsSignup(asRecord(knownSnap.data()), employeeId, shiftId)
          ? knownSnap
          : null;
      const signup = match ? asBookedSignup(match.id, asRecord(match.data())) : null;
      const decision = decideConfirmation({
        companyId,
        memberCompanyId: companyId,
        employeeId,
        memberEmployeeId: employeeId,
        now: Date.now(),
        opening: readOpening(shiftId, openingSnap.exists() ? asRecord(openingSnap.data()) : null),
        signup,
      });
      if (!decision.ok) return { ok: false as const, reason: decision.reason };
      if (!match || !signup || decision.alreadyConfirmed) {
        return { ok: true as const, signup };
      }
      const confirmedAt = new Date().toISOString();
      transaction.update(match.ref, {
        status: "CONFIRMED",
        confirmedAt,
      });
      return {
        ok: true as const,
        signup: { ...signup, status: "CONFIRMED", confirmedAt },
      };
    });
  } catch (error) {
    return remoteBookingError(error);
  }
}

function hoursPayload(entry: HoursEntry): Record<string, unknown> {
  return {
    shiftId: entry.shiftId,
    employeeId: entry.employeeId,
    startTime: entry.startTime,
    endTime: entry.endTime,
    note: entry.note?.trim() ?? "",
    status: "SUBMITTED",
    submittedAt: stamp(entry.submittedAt),
  };
}

/**
 * Changes sent hours only if they still look the way the person saw them, so a
 * manager never approves times that the employee changed a moment earlier.
 */
export async function changeHoursRemote(
  companyId: string,
  seen: HoursEntry,
  change: HoursChange,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const db = getFirebaseFirestore();
  const ref = doc(db, "companies", companyId, "hours", seen.id);
  try {
    return await runTransaction(db, async (transaction) => {
      const snap = await transaction.get(ref);
      if (!snap.exists()) return { ok: false as const, reason: "These hours are no longer there." };
      const latest = hoursFromDoc(snap.id, asRecord(snap.data()));
      if (
        latest.status !== seen.status ||
        latest.startTime !== seen.startTime ||
        latest.endTime !== seen.endTime ||
        (latest.note ?? "") !== (seen.note ?? "")
      ) {
        return {
          ok: false as const,
          reason: "These hours were just changed. Check the new times and try again.",
        };
      }
      transaction.update(ref, { ...change });
      return { ok: true as const };
    });
  } catch {
    return { ok: false, reason: "Could not save the hours. Check your connection and try again." };
  }
}

export async function syncEmployeeActivityRemote(
  companyId: string,
  employeeId: string,
  previous: { signups: ShiftSignup[]; hours: HoursEntry[] },
  next: { signups: ShiftSignup[]; hours: HoursEntry[] },
): Promise<void> {
  if (!canUseFirestore()) return;
  // Signup writes go through bookShiftRemote, confirmShiftRemote, and cancelShiftRemote
  // so a timed-out retry cannot create a second assignment.
  const db = getFirebaseFirestore();
  const previousHours = new Set(
    previous.hours.filter((entry) => entry.employeeId === employeeId).map((entry) => entry.id),
  );
  for (const entry of next.hours) {
    if (entry.employeeId !== employeeId || previousHours.has(entry.id)) continue;
    await setDoc(doc(db, "companies", companyId, "hours", entry.id), hoursPayload(entry));
  }
}

type WatchParts = {
  profile: Record<string, unknown> | null;
  schedule: Record<string, unknown> | null;
  drafts: Shift[];
  draftsLoaded: boolean;
  roster: User[];
  signups: ShiftSignup[];
  hours: HoursEntry[];
  availability: AvailabilityWindow[];
  timeOff: TimeOffRequest[];
  availabilityLoaded: boolean;
  timeOffLoaded: boolean;
  emails: Map<string, string>;
  assignments: AssignmentRecord[];
};

export function watchManagerWorkspace(
  companyId: string,
  onCompany: (company: Company) => void,
  onError?: (message: string) => void,
): Unsubscribe | null {
  if (!canUseFirestore()) return null;
  const db = getFirebaseFirestore();
  const parts: WatchParts = {
    profile: null,
    schedule: null,
    drafts: [],
    draftsLoaded: false,
    roster: [],
    signups: [],
    hours: [],
    availability: [],
    timeOff: [],
    availabilityLoaded: false,
    timeOffLoaded: false,
    emails: new Map(),
    assignments: [],
  };

  const fail = () => {
    onError?.(COMPANY_READ_ERROR);
  };

  const emit = () => {
    if (!parts.profile || !parts.draftsLoaded || !parts.availabilityLoaded || !parts.timeOffLoaded) return;
    const roster = parts.roster.map((employee) => ({
      ...employee,
      email: parts.emails.get(employee.id) ?? employee.email,
    }));
    onCompany(
      companyFromParts({
        companyId,
        profile: parts.profile,
        schedule: parts.schedule,
        draftShifts: parts.drafts,
        roster,
        signups: parts.signups,
        hours: parts.hours,
        availability: parts.availability,
        timeOff: parts.timeOff,
        assignments: parts.assignments,
      }),
    );
  };

  const unsubs = [
    onSnapshot(
      doc(db, "companies", companyId),
      (snap) => {
        if (!snap.exists()) return;
        parts.profile = asRecord(snap.data());
        emit();
      },
      fail,
    ),
    onSnapshot(
      doc(db, "companies", companyId, "published", "schedule"),
      (snap) => {
        parts.schedule = snap.exists() ? asRecord(snap.data()) : null;
        emit();
      },
      fail,
    ),
    onSnapshot(
      doc(db, "companies", companyId, "drafts", "rota"),
      (snap) => {
        parts.drafts = snap.exists() ? asShifts(asRecord(snap.data()).shifts) : [];
        parts.draftsLoaded = true;
        emit();
      },
      fail,
    ),
    onSnapshot(
      collection(db, "companies", companyId, "roster"),
      (snap) => {
        parts.roster = snap.docs.map((item) => userFromRoster(asRecord(item.data())));
        emit();
      },
      fail,
    ),
    onSnapshot(
      collection(db, "companies", companyId, "signups"),
      (snap) => {
        parts.signups = snap.docs.map((item) => signupFromDoc(item.id, asRecord(item.data())));
        emit();
      },
      fail,
    ),
    onSnapshot(
      collection(db, "companies", companyId, "hours"),
      (snap) => {
        parts.hours = snap.docs.map((item) => hoursFromDoc(item.id, asRecord(item.data())));
        emit();
      },
      fail,
    ),
    onSnapshot(
      collection(db, "companies", companyId, "availability"),
      (snap) => {
        parts.availability = snap.docs
          .map((item) => availabilityFromDoc(item.id, asRecord(item.data())))
          .filter((item): item is AvailabilityWindow => Boolean(item));
        parts.availabilityLoaded = true;
        emit();
      },
      fail,
    ),
    onSnapshot(
      collection(db, "companies", companyId, "timeOff"),
      (snap) => {
        parts.timeOff = snap.docs
          .map((item) => timeOffFromDoc(item.id, asRecord(item.data())))
          .filter((item): item is TimeOffRequest => Boolean(item));
        parts.timeOffLoaded = true;
        emit();
      },
      fail,
    ),
    onSnapshot(
      collection(db, "companies", companyId, "directory"),
      (snap) => {
        parts.emails = new Map();
        snap.forEach((item) => {
          const email = item.data().email;
          if (typeof email === "string") parts.emails.set(item.id, email);
        });
        emit();
      },
      fail,
    ),
    onSnapshot(
      collection(db, "companies", companyId, "assignments"),
      (snap) => {
        parts.assignments = snap.docs.flatMap((item) => assignmentFromDoc(item.data()));
        emit();
      },
      fail,
    ),
  ];

  return () => {
    unsubs.forEach((stop) => stop());
  };
}

export function watchEmployeeWorkspace(
  companyId: string,
  employeeId: string,
  onCompany: (company: Company) => void,
  onError?: (message: string) => void,
): Unsubscribe | null {
  if (!canUseFirestore()) return null;
  const db = getFirebaseFirestore();
  const parts: WatchParts = {
    profile: null,
    schedule: null,
    drafts: [],
    draftsLoaded: true,
    roster: [],
    signups: [],
    hours: [],
    availability: [],
    timeOff: [],
    availabilityLoaded: false,
    timeOffLoaded: false,
    emails: new Map(),
    assignments: [],
  };

  const fail = () => {
    onError?.(COMPANY_READ_ERROR);
  };

  const emit = () => {
    if (!parts.schedule || !parts.availabilityLoaded || !parts.timeOffLoaded) return;
    onCompany(
      companyFromParts({
        companyId,
        profile: null,
        schedule: parts.schedule,
        roster: parts.roster.map((employee) => ({
          ...employee,
          email: employee.id === employeeId ? (parts.emails.get(employee.id) ?? "") : "",
        })),
        signups: parts.signups,
        hours: parts.hours.filter((entry) => entry.employeeId === employeeId),
        availability: parts.availability,
        timeOff: parts.timeOff,
        assignments: parts.assignments,
      }),
    );
  };

  const unsubs = [
    onSnapshot(
      doc(db, "companies", companyId, "published", "schedule"),
      (snap) => {
        if (!snap.exists()) return;
        parts.schedule = asRecord(snap.data());
        emit();
      },
      fail,
    ),
    onSnapshot(
      collection(db, "companies", companyId, "roster"),
      (snap) => {
        parts.roster = snap.docs.map((item) => userFromRoster(asRecord(item.data())));
        emit();
      },
      fail,
    ),
    onSnapshot(
      collection(db, "companies", companyId, "signups"),
      (snap) => {
        parts.signups = snap.docs.map((item) => signupFromDoc(item.id, asRecord(item.data())));
        emit();
      },
      fail,
    ),
    onSnapshot(
      query(
        collection(db, "companies", companyId, "hours"),
        where("employeeId", "==", employeeId),
      ),
      (snap) => {
        parts.hours = snap.docs.map((item) => hoursFromDoc(item.id, asRecord(item.data())));
        emit();
      },
      fail,
    ),
    onSnapshot(
      query(
        collection(db, "companies", companyId, "availability"),
        where("employeeId", "==", employeeId),
      ),
      (snap) => {
        parts.availability = snap.docs
          .map((item) => availabilityFromDoc(item.id, asRecord(item.data())))
          .filter((item): item is AvailabilityWindow => Boolean(item));
        parts.availabilityLoaded = true;
        emit();
      },
      fail,
    ),
    onSnapshot(
      query(
        collection(db, "companies", companyId, "timeOff"),
        where("employeeId", "==", employeeId),
      ),
      (snap) => {
        parts.timeOff = snap.docs
          .map((item) => timeOffFromDoc(item.id, asRecord(item.data())))
          .filter((item): item is TimeOffRequest => Boolean(item));
        parts.timeOffLoaded = true;
        emit();
      },
      fail,
    ),
    onSnapshot(
      doc(db, "companies", companyId, "directory", employeeId),
      (snap) => {
        if (snap.exists() && typeof snap.data().email === "string") {
          parts.emails.set(employeeId, snap.data().email);
        }
        emit();
      },
      fail,
    ),
    onSnapshot(
      collection(db, "companies", companyId, "assignments"),
      (snap) => {
        parts.assignments = snap.docs.flatMap((item) => assignmentFromDoc(item.data()));
        emit();
      },
      fail,
    ),
  ];

  return () => {
    unsubs.forEach((stop) => stop());
  };
}
