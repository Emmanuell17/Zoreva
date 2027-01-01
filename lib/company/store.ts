import { hoursSeed } from "@/lib/mocks/hours";
import { shiftsSeed } from "@/lib/mocks/shifts";
import { signupsSeed } from "@/lib/mocks/signups";
import { CURRENT_EMPLOYEE_ID, usersSeed } from "@/lib/mocks/users";
import {
  CompanyReadError,
  JoinFailed,
  clearClosedCompanyLinksRemote,
  companyClosedForEmployeeRemote,
  deleteCompanyRemote,
  ensureOwnerMembershipRemote,
  isPermissionDenied,
  finishRemovalRemote,
  joinCompanyRemote,
  leaveCompanyRemote,
  loadCompanyIdForEmailRemote,
  loadCompanyIdForOwnerRemote,
  loadEmployeeCompanyRemote,
  loadManagerCompanyRemote,
  loadMembershipRemote,
  migrateManagerWorkspaceRemote,
  removeEmployeeRemote,
  syncEmployeeActivityRemote,
  updatePublishedScheduleRemote,
  updateRosterAreasRemote,
  updateRosterNameRemote,
  watchEmployeeWorkspace,
  watchManagerWorkspace,
  watchMembership,
} from "@/lib/company/cloud";
import { attachAuthEmployee } from "@/lib/company/membership";
import {
  findLocalCompanyForManager,
  forgetCompanyLocal,
  getCompanyById,
  getCompanyIdForJoinCode,
  getMembership,
  hasCompletedSetup as readCompletedSetup,
  hasJoinedCompany as readJoinedCompany,
  persistCompany,
  saveCompanyLocal,
  saveMembership,
  saveOwnerEmail,
  uniqueJoinCode,
  withSecureJoinCode,
} from "@/lib/company/persistence";
import { normalizeJoinCode } from "@/lib/company/join-code";
import { areaKey, MAX_PERSON_AREAS, uniqueAreas } from "@/lib/shifts/areas";
import { canUseFirestore } from "@/lib/firebase/firestore";
import { JOIN_CODE_TTL_MS, redactCompanyForMember } from "@/lib/security/policy";
import {
  keepLocalSchedule,
  noteLocalEdit,
  noteRemoteFailed,
  noteRemoteSucceeded,
  scheduleSignature,
  type ScheduleSync,
} from "@/lib/company/schedule-sync";
import { prunePassedSchedule } from "@/lib/shift-utils";
import { buildCompanyWorkspace } from "@/lib/company/build-workspace";
import type {
  AvailabilityWindow,
  Company,
  CompanySetupInput,
  HoursEntry,
  Role,
  Shift,
  ShiftSignup,
  TimeOffRequest,
  User,
} from "@/types";
import type { Unsubscribe } from "firebase/firestore";

type ScheduleState = {
  shifts: Shift[];
  signups: ShiftSignup[];
  hours: HoursEntry[];
};

type ScheduleBridge = {
  load: (state: ScheduleState) => void;
};

let activeCompany: Company | null = null;
let currentEmployeeId = CURRENT_EMPLOYEE_ID;
let applyingSchedule = false;
let scheduleBridge: ScheduleBridge | null = null;
let remoteUnsub: Unsubscribe | null = null;
let membershipUnsub: Unsubscribe | null = null;
let formerCompanyName: string | null = null;

type SessionAccess = {
  uid: string;
  role: Role;
  companyId: string;
  employeeId: string;
};

let session: SessionAccess | null = null;
let workspaceError: string | null = null;
let watchFailed = false;
let lastHydrate: {
  role: Role | null;
  uid?: string | null;
  email?: string | null;
  configured: boolean;
} | null = null;

function reportWorkspaceError(message: string) {
  watchFailed = true;
  if (workspaceError === message) return;
  workspaceError = message;
  notify();
}

function clearWorkspaceError() {
  watchFailed = false;
  if (!workspaceError) return;
  workspaceError = null;
  notify();
}

export function getWorkspaceError(): string | null {
  return workspaceError;
}

export async function retryWorkspaceLoad(): Promise<void> {
  watchFailed = false;
  workspaceError = null;
  notify();
  if (lastHydrate) {
    await hydrateWorkspace(lastHydrate);
    return;
  }
  if (session) startWatch(session.companyId);
}

async function readRemote<T>(
  work: () => Promise<T>,
): Promise<{ ok: true; value: T } | { ok: false }> {
  try {
    return { ok: true, value: await work() };
  } catch (error) {
    if (error instanceof CompanyReadError) {
      reportWorkspaceError(error.message);
      return { ok: false };
    }
    throw error;
  }
}

function setSession(next: SessionAccess | null) {
  session = next;
}

const listeners = new Set<() => void>();
const SAVE_FAILED = "Could not save the rota. Your changes are still on this device.";

type ScheduleSaveResult = { ok: true } | { ok: false; reason: string };
type ScheduleSaveSnapshot = { phase: ScheduleSync["phase"]; message: string | null };

let syncState: ScheduleSync = { localRevision: 0, syncedRevision: 0, phase: "idle" };
let saveSnapshot: ScheduleSaveSnapshot = { phase: "idle", message: null };
const saveListeners = new Set<() => void>();
let writeQueue: Promise<void> = Promise.resolve();
let activeWrite: Promise<ScheduleSaveResult> = Promise.resolve({ ok: true });
let ackedActivity: { signups: ShiftSignup[]; hours: HoursEntry[] } | null = null;
let expectedSignature: string | null = null;
let heldRemote: Company | null = null;
let heldRemoteTimer: ReturnType<typeof setTimeout> | null = null;

/** How long to prefer this device's copy while the server catches up with its own write. */
const OWN_WRITE_WAIT_MS = 3000;

function dropHeldRemote() {
  heldRemote = null;
  if (heldRemoteTimer) clearTimeout(heldRemoteTimer);
  heldRemoteTimer = null;
}

/**
 * Someone else can change the schedule while a write is on its way, and then
 * the server copy never matches what was written. Accept it after a short wait
 * instead of showing an old schedule until the next reload.
 */
function acceptRemoteAfterWait(company: Company) {
  heldRemote = company;
  if (heldRemoteTimer) return;
  heldRemoteTimer = setTimeout(() => {
    const latest = heldRemote;
    dropHeldRemote();
    if (!latest || syncState.localRevision !== syncState.syncedRevision) return;
    expectedSignature = null;
    acceptRemoteCompany(latest);
  }, OWN_WRITE_WAIT_MS);
}

function notify() {
  listeners.forEach((listener) => listener());
}

function publishSave(phase: ScheduleSync["phase"]) {
  const message = phase === "failed" ? SAVE_FAILED : null;
  if (saveSnapshot.phase === phase && saveSnapshot.message === message) return;
  saveSnapshot = { phase, message };
  saveListeners.forEach((listener) => listener());
}

function applySync(next: ScheduleSync) {
  syncState = next;
  publishSave(next.phase);
}

function rememberAcked(company: Company) {
  ackedActivity = {
    signups: company.signups.map((signup) => ({ ...signup })),
    hours: company.hours.map((entry) => ({ ...entry })),
  };
}

function snapshotCompany(company: Company): Company {
  return {
    ...company,
    shifts: company.shifts.map((shift) => ({ ...shift })),
    signups: company.signups.map((signup) => ({ ...signup })),
    hours: company.hours.map((entry) => ({ ...entry })),
  };
}

function queueScheduleWrite(company: Company, revision: number): Promise<ScheduleSaveResult> {
  const payload = snapshotCompany(company);
  const previous = ackedActivity ?? { signups: [], hours: [] };
  const result = writeQueue.then(async (): Promise<ScheduleSaveResult> => {
    if (revision !== syncState.localRevision) return { ok: true };
    try {
      if (session?.role === "ADMIN" && session.companyId === payload.id) {
        await updatePublishedScheduleRemote(payload);
      } else if (session?.role === "EMPLOYEE" && session.companyId === payload.id) {
        await syncEmployeeActivityRemote(
          session.companyId,
          session.employeeId,
          previous,
          payload,
        );
      } else {
        if (revision === syncState.localRevision) applySync(noteRemoteFailed(syncState, revision));
        return { ok: false, reason: SAVE_FAILED };
      }
      if (revision !== syncState.localRevision) return { ok: true };
      rememberAcked(payload);
      expectedSignature = scheduleSignature(payload);
      applySync(noteRemoteSucceeded(syncState, revision));
      return { ok: true };
    } catch {
      if (revision !== syncState.localRevision) return { ok: true };
      applySync(noteRemoteFailed(syncState, revision));
      return { ok: false, reason: SAVE_FAILED };
    }
  });
  writeQueue = result.then(
    () => undefined,
    () => undefined,
  );
  activeWrite = result;
  return result;
}

function beginScheduleWrite(company: Company): Promise<ScheduleSaveResult> {
  if (!session || session.companyId !== company.id || !canUseFirestore()) {
    rememberAcked(company);
    syncState = { ...syncState, syncedRevision: syncState.localRevision, phase: "idle" };
    publishSave("idle");
    activeWrite = Promise.resolve({ ok: true });
    return activeWrite;
  }
  expectedSignature = null;
  applySync(noteLocalEdit(syncState));
  return queueScheduleWrite(company, syncState.localRevision);
}

export function subscribeScheduleSave(listener: () => void) {
  saveListeners.add(listener);
  return () => {
    saveListeners.delete(listener);
  };
}

export function getScheduleSaveStatus(): ScheduleSaveSnapshot {
  return saveSnapshot;
}

export function flushScheduleSave(): Promise<ScheduleSaveResult> {
  if (syncState.phase === "failed" && activeCompany) return retryScheduleSave();
  return activeWrite;
}

export function retryScheduleSave(): Promise<ScheduleSaveResult> {
  if (!activeCompany) return Promise.resolve({ ok: true });
  if (syncState.phase !== "failed" && syncState.localRevision === syncState.syncedRevision) {
    return Promise.resolve({ ok: true });
  }
  if (syncState.phase !== "saving") applySync({ ...syncState, phase: "saving" });
  return queueScheduleWrite(activeCompany, syncState.localRevision);
}

function demoSchedule(): ScheduleState {
  return {
    shifts: shiftsSeed.map((shift) => ({ ...shift })),
    signups: signupsSeed.map((signup) => ({ ...signup })),
    hours: hoursSeed.map((entry) => ({ ...entry })),
  };
}

function stopWatch() {
  dropHeldRemote();
  remoteUnsub?.();
  remoteUnsub = null;
  membershipUnsub?.();
  membershipUnsub = null;
  if (typeof document !== "undefined") {
    document.removeEventListener("visibilitychange", onWorkspaceVisible);
  }
}

function withoutPassedShifts(company: Company, now = new Date()): Company | null {
  return prunePassedSchedule(company, now);
}

function dropPassedShifts() {
  if (!activeCompany || applyingSchedule) return;
  const next = withoutPassedShifts(activeCompany);
  if (!next) return;
  applyCompany(next, { persist: true });
}

function onWorkspaceVisible() {
  if (document.visibilityState === "visible") dropPassedShifts();
}

function acceptRemoteCompany(company: Company) {
  if (watchFailed || applyingSchedule) return;
  if (!activeCompany || activeCompany.id !== company.id || !session) return;
  clearWorkspaceError();
  const view =
    session.role === "EMPLOYEE"
      ? redactCompanyForMember(company, {
          uid: session.uid,
          membership: {
            userId: session.uid,
            companyId: session.companyId,
            employeeId: session.employeeId,
            role: "EMPLOYEE",
          },
        })
      : company;
  if (!view) return;
  const remoteSignature = scheduleSignature(view);
  const merged = keepLocalSchedule(
    activeCompany,
    view,
    syncState,
    expectedSignature,
    remoteSignature,
  );
  if (
    syncState.localRevision === syncState.syncedRevision &&
    (expectedSignature === null || expectedSignature === remoteSignature)
  ) {
    expectedSignature = null;
    dropHeldRemote();
    rememberAcked(merged);
  } else if (syncState.localRevision === syncState.syncedRevision) {
    acceptRemoteAfterWait(company);
  }
  saveCompanyLocal(merged);
  applyCompany(merged, { persist: false, employeeId: session.employeeId });
}

/** The manager removed this person, here or while the app was closed. */
function endMembership(uid: string) {
  const companyId = getMembership(uid)?.companyId;
  const name = companyId ? getCompanyById(companyId)?.companyName : null;
  if (companyId) forgetCompanyLocal(companyId);
  stopWatch();
  setSession(null);
  formerCompanyName = name ?? null;
  applyCompany(null);
  clearWorkspaceError();
}

/** The company this person was just removed from, so the join page can say why they are there. */
export function getFormerCompanyName(): string | null {
  return formerCompanyName;
}

function startWatch(companyId: string) {
  stopWatch();
  if (session?.companyId === companyId) {
    remoteUnsub =
      session.role === "ADMIN"
        ? watchManagerWorkspace(companyId, acceptRemoteCompany, reportWorkspaceError)
        : watchEmployeeWorkspace(
            companyId,
            session.employeeId,
            acceptRemoteCompany,
            reportWorkspaceError,
          );
    if (session.role === "EMPLOYEE") {
      const { uid } = session;
      membershipUnsub = watchMembership(uid, () => {
        if (session?.uid === uid && session.companyId === companyId) endMembership(uid);
      });
    }
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onWorkspaceVisible);
  }
}

export function subscribeCompany(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getActiveCompany(): Company | null {
  return activeCompany;
}

export function updateStaffing(staffing: {
  availability: AvailabilityWindow[];
  timeOff: TimeOffRequest[];
}) {
  if (!activeCompany) return;
  activeCompany = saveCompanyLocal({
    ...activeCompany,
    availability: staffing.availability,
    timeOff: staffing.timeOff,
  });
  notify();
}

/** Shows hours that are already saved on the server, without writing the schedule again. */
export function applySavedHours(entry: HoursEntry) {
  if (!activeCompany) return;
  const next = saveCompanyLocal({
    ...activeCompany,
    hours: activeCompany.hours.map((item) => (item.id === entry.id ? { ...entry } : item)),
  });
  // An older server copy that is still on its way must not bring the old hours back.
  if (syncState.localRevision === syncState.syncedRevision) expectedSignature = scheduleSignature(next);
  applyCompany(next, { persist: false });
}

export function getCurrentEmployeeId(): string {
  return currentEmployeeId;
}

export function getBookingSession(): {
  uid: string;
  role: Role;
  companyId: string;
  employeeId: string;
} | null {
  return session ? { ...session } : null;
}

export function getActiveEmployees(): User[] {
  if (activeCompany) {
    return activeCompany.employees.map((employee) => ({ ...employee }));
  }
  return usersSeed.map((user) => ({ ...user }));
}

export const MAX_NAME_LENGTH = 80;

export async function updateOwnName(
  name: string,
): Promise<{ ok: true; name: string } | { ok: false; reason: string }> {
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (!trimmed) return { ok: false, reason: "Enter your name." };
  if (trimmed.length > MAX_NAME_LENGTH) {
    return { ok: false, reason: `Keep your name under ${MAX_NAME_LENGTH} characters.` };
  }
  const company = activeCompany;
  if (!company) return { ok: false, reason: "Join a company first." };
  const employeeId = currentEmployeeId;
  if (!company.employees.some((employee) => employee.id === employeeId)) {
    return { ok: false, reason: "Your profile was not found. Sign out and back in." };
  }

  if (canUseFirestore() && session) {
    if (session.role !== "EMPLOYEE" || session.employeeId !== employeeId) {
      return { ok: false, reason: "Only employees can change their name here." };
    }
    try {
      await updateRosterNameRemote(session.companyId, employeeId, trimmed);
    } catch {
      return { ok: false, reason: "Could not save your name. Check your connection and try again." };
    }
  }

  if (activeCompany?.id === company.id) {
    activeCompany = saveCompanyLocal({
      ...activeCompany,
      employees: activeCompany.employees.map((employee) =>
        employee.id === employeeId ? { ...employee, name: trimmed } : employee,
      ),
    });
    notify();
  }
  return { ok: true, name: trimmed };
}

/** Sets the areas someone can pick shifts in. An empty list means any area. */
export async function updatePersonAreas(
  employeeId: string,
  areas: string[],
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const company = activeCompany;
  if (!company?.employees.some((employee) => employee.id === employeeId)) {
    return { ok: false, reason: "This person is no longer on your team." };
  }
  const next = uniqueAreas(areas).map(areaKey);
  if (next.length > MAX_PERSON_AREAS) {
    return { ok: false, reason: `Choose up to ${MAX_PERSON_AREAS} areas.` };
  }
  if (canUseFirestore()) {
    if (session?.role !== "ADMIN" || session.companyId !== company.id) {
      return { ok: false, reason: "Only the manager can change where people work." };
    }
    try {
      await updateRosterAreasRemote(company.id, employeeId, next);
    } catch {
      return { ok: false, reason: "Could not save the areas. Check your connection and try again." };
    }
  }
  if (activeCompany?.id === company.id) {
    activeCompany = saveCompanyLocal({
      ...activeCompany,
      employees: activeCompany.employees.map((employee) =>
        employee.id === employeeId ? { ...employee, areas: next } : employee,
      ),
    });
    notify();
  }
  return { ok: true };
}

export function registerScheduleBridge(bridge: ScheduleBridge) {
  scheduleBridge = bridge;
}

export async function persistActiveSchedule(state: ScheduleState): Promise<void> {
  if (applyingSchedule || !activeCompany) return;

  activeCompany = saveCompanyLocal({
    ...activeCompany,
    shifts: state.shifts.map((shift) => ({ ...shift })),
    signups: state.signups.map((signup) => ({ ...signup })),
    hours: state.hours.map((entry) => ({ ...entry })),
  });
  void beginScheduleWrite(activeCompany);
}

function applyCompany(
  company: Company | null,
  options?: { persist?: boolean; employeeId?: string },
) {
  const pruned = company ? withoutPassedShifts(company) : null;
  const next = pruned ?? company;
  activeCompany = next;
  currentEmployeeId = options?.employeeId ?? currentEmployeeId;
  if (!next) {
    currentEmployeeId = CURRENT_EMPLOYEE_ID;
  }

  applyingSchedule = true;
  scheduleBridge?.load(
    next
      ? {
          shifts: next.shifts.map((shift) => ({ ...shift })),
          signups: next.signups.map((signup) => ({ ...signup })),
          hours: next.hours.map((entry) => ({ ...entry })),
        }
      : demoSchedule(),
  );
  applyingSchedule = false;

  if (next && (pruned || options?.persist !== false)) {
    activeCompany = saveCompanyLocal(next);
    if (session?.role === "ADMIN" && session.companyId === next.id && canUseFirestore()) {
      void beginScheduleWrite(activeCompany);
    }
  }

  notify();
}

export async function deleteActiveCompany(input: {
  confirmName: string;
  authEmail?: string | null;
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const company = activeCompany;
  if (!company) return { ok: false, reason: "There is no company open to delete." };
  if (input.confirmName.trim() !== company.companyName.trim()) {
    return { ok: false, reason: "Type the company name exactly as shown to confirm." };
  }
  if (canUseFirestore()) {
    if (
      !session ||
      session.role !== "ADMIN" ||
      session.companyId !== company.id ||
      company.ownerId !== session.uid
    ) {
      return { ok: false, reason: "Only the manager who owns this company can delete it." };
    }
    stopWatch();
    try {
      await deleteCompanyRemote({
        companyId: company.id,
        ownerId: session.uid,
        joinCode: company.joinCode,
        authEmail: input.authEmail,
      });
    } catch {
      startWatch(company.id);
      return {
        ok: false,
        reason:
          "Could not finish deleting the company. Some records may already be removed. Check your connection and try again to finish.",
      };
    }
  }
  forgetCompanyLocal(company.id);
  stopWatch();
  setSession(null);
  activeCompany = null;
  applyCompany(null);
  return { ok: true };
}

/** Ends the person's access and erases their records. The roster entry goes last. */
export async function removeActiveEmployee(
  employeeId: string,
  saveRota: () => Promise<{ ok: true } | { ok: false; reason: string }>,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const company = activeCompany;
  const person = company?.employees.find((employee) => employee.id === employeeId);
  if (!company || !person) return { ok: false, reason: "This person is no longer on your team." };
  const remote = canUseFirestore();
  if (remote && (session?.role !== "ADMIN" || session.companyId !== company.id)) {
    return { ok: false, reason: "Only the manager can remove people." };
  }
  const nextCode = uniqueJoinCode();
  const nextExpiresAt = Date.now() + JOIN_CODE_TTL_MS;
  const failed = {
    ok: false as const,
    reason: `Could not finish removing ${person.name}. Check your connection and try again.`,
  };
  try {
    await removeEmployeeRemote({
      companyId: company.id,
      employeeId,
      alreadyLeft: Boolean(person.leftAt),
      joinCode: { current: company.joinCode, next: nextCode, nextExpiresAt },
    });
    const saved = await saveRota();
    if (!saved.ok) return failed;
    if (remote) await finishRemovalRemote(company.id, employeeId);
  } catch {
    return failed;
  }
  if (activeCompany?.id === company.id) {
    activeCompany = saveCompanyLocal({
      ...activeCompany,
      ...(person.leftAt
        ? {}
        : { joinCode: nextCode, joinCodeExpiresAt: new Date(nextExpiresAt).toISOString() }),
      employees: activeCompany.employees.filter((employee) => employee.id !== employeeId),
      availability: (activeCompany.availability ?? []).filter((item) => item.employeeId !== employeeId),
      timeOff: (activeCompany.timeOff ?? []).filter((item) => item.employeeId !== employeeId),
    });
    notify();
  }
  return { ok: true };
}

/**
 * Removes what the signed-in person stored with their company. Safe to repeat.
 * Local data is kept until forgetOwnCompany, so the page stays open if a later step fails.
 */
export async function leaveOwnCompany(
  uid: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  stopWatch();
  const left = await leaveCompanyRemote(uid);
  if (!left.ok && session) startWatch(session.companyId);
  return left;
}

export function forgetOwnCompany(uid: string) {
  const companyId = getMembership(uid)?.companyId;
  if (companyId) forgetCompanyLocal(companyId);
}

export function activateDemoWorkspace() {
  stopWatch();
  setSession(null);
  if (activeCompany === null && typeof window === "undefined") return;
  applyCompany(null);
}

function activateCompany(company: Company, employeeId?: string) {
  rememberAcked(company);
  applyCompany(company, { persist: false, employeeId });
  startWatch(company.id);
}

export function activateWorkspaceForOwner(
  ownerId: string | null | undefined,
  email?: string | null,
) {
  if (!ownerId) {
    activateDemoWorkspace();
    return false;
  }

  const company = findLocalCompanyForManager({ ownerId, email });
  if (!company) {
    activateDemoWorkspace();
    return false;
  }

  activateCompany(ensureJoinCode(company));
  return true;
}

export function activateWorkspaceForMember(userId: string | null | undefined) {
  if (!userId) {
    activateDemoWorkspace();
    return false;
  }

  const membership = getMembership(userId);
  const company = getCompanyById(membership?.companyId);
  if (!membership || !company) {
    activateDemoWorkspace();
    return false;
  }

  activateCompany(company, membership.employeeId);
  return true;
}

function ensureJoinCode(company: Company): Company {
  if (normalizeJoinCode(company.joinCode)) return saveCompanyLocal(company);
  return saveCompanyLocal(withSecureJoinCode(company).company);
}

export function hasCompletedSetup(
  ownerId: string | null | undefined,
  email?: string | null,
): boolean {
  return readCompletedSetup(ownerId, email);
}

export function hasJoinedCompany(userId: string | null | undefined): boolean {
  return readJoinedCompany(userId);
}

export async function persistNewCompanyWorkspace(
  ownerId: string,
  input: CompanySetupInput,
  authEmail?: string | null,
): Promise<Company> {
  const company = buildCompanyWorkspace(ownerId, input);
  const saved = await persistCompany(company, {
    mode: canUseFirestore() ? "create" : "local",
    authEmail: authEmail ?? input.email,
  });
  setSession({
    uid: ownerId,
    role: "ADMIN",
    companyId: saved.id,
    employeeId: `${saved.id}_${ownerId}`,
  });
  activateCompany(saved);
  return saved;
}

export function ownerIdFromAuth(options: {
  uid?: string | null;
  configured: boolean;
}): string | null {
  if (options.uid) return options.uid;
  if (!options.configured) return "local-dev";
  return null;
}

async function publishManagerCompany(
  company: Company,
  uid: string,
  legacy: boolean,
): Promise<Company | null> {
  if (company.ownerId !== uid) return null;
  const rotated = withSecureJoinCode(company);
  const membership = await loadMembershipRemote(uid);
  if (
    membership &&
    (membership.userId !== uid ||
      membership.role !== "ADMIN" ||
      membership.companyId !== company.id)
  ) {
    return null;
  }
  if (!membership) {
    try {
      await ensureOwnerMembershipRemote(rotated.company);
    } catch (error) {
      if (isPermissionDenied(error)) return null;
      throw error;
    }
  }
  // Rewriting everything on each visit could undo a change made elsewhere.
  if (membership && !legacy && rotated.company.joinCode === normalizeJoinCode(company.joinCode)) {
    return saveCompanyLocal(rotated.company);
  }
  try {
    await migrateManagerWorkspaceRemote(rotated.company, rotated.previousJoinCode);
  } catch (error) {
    if (isPermissionDenied(error)) return null;
    throw error;
  }
  return saveCompanyLocal(rotated.company);
}

function activateManager(company: Company, uid: string) {
  setSession({
    uid,
    role: "ADMIN",
    companyId: company.id,
    employeeId: `${company.id}_${uid}`,
  });
  activateCompany(company);
}

function activateEmployee(company: Company, uid: string, employeeId: string) {
  formerCompanyName = null;
  const view =
    redactCompanyForMember(
      { ...company, id: company.id },
      {
        uid,
        membership: {
          userId: uid,
          companyId: company.id,
          employeeId,
          role: "EMPLOYEE",
        },
      },
    ) ?? company;
  setSession({
    uid,
    role: "EMPLOYEE",
    companyId: company.id,
    employeeId,
  });
  saveMembership({
    userId: uid,
    companyId: company.id,
    employeeId,
    role: "EMPLOYEE",
  });
  activateCompany(saveCompanyLocal(view), employeeId);
}

export async function hydrateWorkspace(options: {
  role: Role | null;
  uid?: string | null;
  email?: string | null;
  configured: boolean;
}): Promise<{ role: Role | null }> {
  const ownerId = ownerIdFromAuth({
    uid: options.uid,
    configured: options.configured,
  });

  if (options.configured && options.uid && canUseFirestore()) {
    lastHydrate = options;
    const membershipRead = await readRemote(() => loadMembershipRemote(options.uid));
    if (!membershipRead.ok) return { role: options.role };
    let membership = membershipRead.value;
    if (
      membership &&
      membership.userId === options.uid &&
      membership.role === "ADMIN"
    ) {
      const adminMembership = membership;
      const loadedRead = await readRemote(() =>
        loadManagerCompanyRemote(adminMembership.companyId),
      );
      if (!loadedRead.ok) return { role: "ADMIN" };
      const loaded = loadedRead.value;
      if (!loaded && (await clearClosedCompanyLinksRemote(options.uid, options.email))) {
        forgetCompanyLocal(adminMembership.companyId);
        membership = null;
      }
      if (loaded && loaded.company.ownerId === options.uid) {
        let published: Company | null = null;
        try {
          published = await publishManagerCompany(loaded.company, options.uid, loaded.legacy);
        } catch (error) {
          if (error instanceof CompanyReadError) {
            reportWorkspaceError(error.message);
            return { role: "ADMIN" };
          }
          throw error;
        }
        if (published) {
          if (options.email) saveOwnerEmail(options.email, published.id);
          saveMembership(adminMembership);
          clearWorkspaceError();
          activateManager(published, options.uid);
          return { role: "ADMIN" };
        }
      }
    }

    if (membership && membership.userId === options.uid && membership.role === "EMPLOYEE") {
      const employeeCompanyId = membership.companyId;
      const closedRead = await readRemote(() =>
        companyClosedForEmployeeRemote(employeeCompanyId),
      );
      if (!closedRead.ok) return { role: "EMPLOYEE" };
      if (closedRead.value && (await clearClosedCompanyLinksRemote(options.uid, options.email))) {
        forgetCompanyLocal(membership.companyId);
        membership = null;
      }
    }

    if (
      membership &&
      membership.userId === options.uid &&
      membership.role === "EMPLOYEE"
    ) {
      const employeeMembership = membership;
      const remoteRead = await readRemote(() =>
        loadEmployeeCompanyRemote(employeeMembership.companyId, employeeMembership.employeeId),
      );
      if (!remoteRead.ok) return { role: "EMPLOYEE" };
      if (!remoteRead.value) {
        reportWorkspaceError("Could not load your company. Check your connection and try again.");
        return { role: "EMPLOYEE" };
      }
      clearWorkspaceError();
      activateEmployee(remoteRead.value, options.uid, employeeMembership.employeeId);
      return { role: "EMPLOYEE" };
    }

    if (!membership && options.role !== "EMPLOYEE") {
      const ownerRead = await readRemote(() => loadCompanyIdForOwnerRemote(options.uid));
      if (!ownerRead.ok) return { role: options.role };
      let remoteId = ownerRead.value;
      if (!remoteId) {
        const emailRead = await readRemote(() => loadCompanyIdForEmailRemote(options.email));
        if (!emailRead.ok) return { role: options.role };
        remoteId = emailRead.value;
      }
      if (remoteId) {
        const loadedRead = await readRemote(() => loadManagerCompanyRemote(remoteId));
        if (!loadedRead.ok) return { role: options.role };
        const loaded = loadedRead.value;
        if (!loaded) await clearClosedCompanyLinksRemote(options.uid, options.email);
        if (loaded && loaded.company.ownerId === options.uid) {
          let published: Company | null = null;
          try {
            published = await publishManagerCompany(loaded.company, options.uid, loaded.legacy);
          } catch (error) {
            if (error instanceof CompanyReadError) {
              reportWorkspaceError(error.message);
              return { role: "ADMIN" };
            }
            throw error;
          }
          if (published) {
            if (options.email) saveOwnerEmail(options.email, published.id);
            saveMembership({
              userId: options.uid,
              companyId: published.id,
              employeeId: `${published.id}_${options.uid}`,
              role: "ADMIN",
            });
            clearWorkspaceError();
            activateManager(published, options.uid);
            return { role: "ADMIN" };
          }
        }
      }
    }

    if (options.role === "EMPLOYEE") {
      if (getMembership(options.uid)?.role === "EMPLOYEE") {
        endMembership(options.uid);
        return { role: null };
      }
      stopWatch();
      setSession(null);
      applyCompany(null);
      return { role: null };
    }

    return { role: null };
  }

  if (!options.configured && ownerId && options.role !== "EMPLOYEE") {
    const activated = activateWorkspaceForOwner(ownerId, options.email);
    if (activated) return { role: null };
  }

  if (options.role === "EMPLOYEE" && options.uid) {
    const activated = activateWorkspaceForMember(options.uid);
    if (activated) return { role: null };
  }

  activateDemoWorkspace();
  return { role: null };
}

export async function joinCompanyWithCode(input: {
  userId: string;
  code: string;
  name: string;
  email: string;
}): Promise<{ ok: true; company: Company } | { ok: false; reason: string }> {
  const code = normalizeJoinCode(input.code);
  if (code.length < 10 || code.length > 12) {
    return { ok: false, reason: "Enter the 10-character code from your manager." };
  }

  if (canUseFirestore()) {
    try {
      const joined = await joinCompanyRemote(input);
      let remote: Company | null = null;
      try {
        remote = await loadEmployeeCompanyRemote(joined.companyId, joined.employeeId);
      } catch (error) {
        if (!(error instanceof CompanyReadError)) throw error;
        return { ok: false, reason: error.message };
      }
      if (!remote) {
        return {
          ok: false,
          reason: "Could not load your company. Check your connection and try again.",
        };
      }
      clearWorkspaceError();
      activateEmployee(remote, input.userId, joined.employeeId);
      return { ok: true, company: getActiveCompany() ?? remote };
    } catch (error) {
      if (error instanceof JoinFailed) return { ok: false, reason: error.message };
      return {
        ok: false,
        reason: "Could not join right now. Check your connection and try again.",
      };
    }
  }

  const companyId = getCompanyIdForJoinCode(code);
  const company = companyId ? getCompanyById(companyId) : null;
  if (!company) {
    return {
      ok: false,
      reason:
        "That code was not found. Check it with your manager, or wait a moment if they just set up the company.",
    };
  }

  const attached = attachAuthEmployee(company, {
    userId: input.userId,
    name: input.name,
    email: input.email,
  });
  const saved = saveCompanyLocal(attached.company);
  saveMembership({
    userId: input.userId,
    companyId: saved.id,
    employeeId: attached.employee.id,
    role: "EMPLOYEE",
  });
  activateEmployee(saved, input.userId, attached.employee.id);
  return { ok: true, company: getActiveCompany() ?? saved };
}
