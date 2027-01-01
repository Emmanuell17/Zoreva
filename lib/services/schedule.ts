import {
  assignEmployeeRemote,
  bookShiftRemote,
  cancelShiftRemote,
  changeHoursRemote,
  closeOpeningRemote,
  confirmAssignmentRemote,
  confirmShiftRemote,
  releaseAssignmentRemote,
  removeSignupRemote,
  syncShiftOpeningsRemote,
} from "@/lib/company/cloud";
import {
  applySavedHours,
  getActiveCompany,
  getBookingSession,
  getCurrentEmployeeId,
  flushScheduleSave,
  persistActiveSchedule,
  registerScheduleBridge,
  removeActiveEmployee,
} from "@/lib/company/store";
import { assignmentConflicts } from "@/lib/availability/conflicts";
import { getEmployeeName } from "@/lib/services/employees";
import { canUseFirestore } from "@/lib/firebase/firestore";
import {
  coverageForShift,
  duplicateWeek,
  isPublishedShift,
  peopleOnShift,
  weekStartKey,
} from "@/lib/rota/week";
import { prepareHoursApproval, prepareHoursEdit, type HoursChange } from "@/lib/hours/review";
import { hoursSeed } from "@/lib/mocks/hours";
import { shiftsSeed } from "@/lib/mocks/shifts";
import { signupsSeed } from "@/lib/mocks/signups";
import {
  decideBooking,
  decideCancellation,
  decideConfirmation,
  openingFromShift,
  signupDocumentId,
  type BookedSignup,
  type HeldShift,
  type ShiftWriteResult,
} from "@/lib/shifts/booking";
import {
  calendarDayKey,
  hoursForSignup,
  isPastShift,
  isSameShiftSlot,
  isSameShiftTime,
  signupsForShift,
  sortShifts,
} from "@/lib/shift-utils";
import { cleanArea, knownAreas, worksInArea } from "@/lib/shifts/areas";
import { shiftsOverlap } from "@/lib/time/interval";
import { DEFAULT_BUSINESS_TIMEZONE } from "@/lib/time/zoned";
import { uniqueId } from "@/lib/unique-id";
import type { HoursEntry, Shift, ShiftSignup } from "@/types";

export type ScheduleSnapshot = {
  shifts: Shift[];
  signups: ShiftSignup[];
  hours: HoursEntry[];
};

export type CreateShiftInput = {
  date: string | Date;
  startTime: string;
  endTime: string;
  slots: number;
  label?: string | null;
  area?: string | null;
  note?: string | null;
  positions?: string[] | null;
};

export type SubmitHoursInput = {
  shiftId: string;
  employeeId?: string;
  startTime: string;
  endTime: string;
  note?: string | null;
};

let shifts: Shift[] = shiftsSeed.map((shift) => ({ ...shift }));
let signups: ShiftSignup[] = signupsSeed.map((signup) => ({ ...signup }));
let hours: HoursEntry[] = hoursSeed.map((entry) => ({ ...entry }));
let snapshot = buildSnapshot();

const HOLD_MS = 20_000;
const heldSignups = new Map<string, { signup: ShiftSignup; expires: number }>();
/** Booking the same shift again reuses the id, so the time it was chosen tells them apart. */
const heldRemovals = new Map<string, { selectedAt: number; expires: number }>();

const listeners = new Set<() => void>();

function buildSnapshot(): ScheduleSnapshot {
  return {
    shifts: sortShifts(shifts),
    signups: signups.map((signup) => ({ ...signup })),
    hours: hours.map((entry) => ({ ...entry })),
  };
}

const SAVE_FAILED = "Could not save that. Check your connection and try again.";

let commitQueue: Promise<void> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = commitQueue.then(task, task);
  commitQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function restoreSnapshot(previous: ScheduleSnapshot) {
  shifts = previous.shifts.map((shift) => ({ ...shift }));
  signups = previous.signups.map((signup) => ({ ...signup }));
  hours = previous.hours.map((entry) => ({ ...entry }));
  snapshot = buildSnapshot();
  listeners.forEach((listener) => listener());
}

async function commitMutation(): Promise<{ ok: true } | { ok: false; reason: string }> {
  const previous = snapshot;
  try {
    await persistActiveSchedule(buildSnapshot());
    const saved = await flushScheduleSave();
    if (!saved.ok) {
      restoreSnapshot(previous);
      await persistActiveSchedule(buildSnapshot());
      await flushScheduleSave();
      return saved;
    }
  } catch {
    restoreSnapshot(previous);
    return { ok: false, reason: SAVE_FAILED };
  }
  snapshot = buildSnapshot();
  listeners.forEach((listener) => listener());
  return { ok: true };
}

function rememberSignup(signup: ShiftSignup) {
  heldRemovals.delete(signup.id);
  heldSignups.set(signup.id, {
    signup: { ...signup },
    expires: Date.now() + HOLD_MS,
  });
}

function rememberRemoval(signup: ShiftSignup) {
  heldSignups.delete(signup.id);
  heldRemovals.set(signup.id, {
    selectedAt: new Date(signup.selectedAt).getTime(),
    expires: Date.now() + HOLD_MS,
  });
}

function reconcileSignups(incoming: ShiftSignup[]): ShiftSignup[] {
  const now = Date.now();
  for (const [id, held] of heldRemovals) {
    if (held.expires <= now) heldRemovals.delete(id);
  }
  let next = incoming
    .filter(
      (signup) =>
        heldRemovals.get(signup.id)?.selectedAt !== new Date(signup.selectedAt).getTime(),
    )
    .map((signup) => ({ ...signup }));

  for (const [id, held] of heldSignups) {
    if (held.expires <= now) {
      heldSignups.delete(id);
      continue;
    }
    const server = next.find((signup) => signup.id === id);
    if (!server) {
      next = [...next, { ...held.signup }];
      continue;
    }
    if (server.status === "CONFIRMED" || held.signup.status !== "CONFIRMED") {
      heldSignups.delete(id);
      continue;
    }
    next = next.map((signup) => (signup.id === id ? { ...held.signup } : signup));
  }
  return next;
}

function replaceSchedule(state: ScheduleSnapshot) {
  shifts = state.shifts.map((shift) => ({ ...shift }));
  signups = reconcileSignups(state.signups);
  hours = state.hours.map((entry) => ({ ...entry }));
  snapshot = buildSnapshot();
  listeners.forEach((listener) => listener());
}

function upsertSignup(signup: ShiftSignup) {
  const index = signups.findIndex((item) => item.id === signup.id);
  if (index === -1) {
    signups = [...signups, signup];
    return;
  }
  signups = signups.map((item, itemIndex) => (itemIndex === index ? signup : item));
}

function asSignup(signup: BookedSignup): ShiftSignup {
  return {
    id: signup.id,
    shiftId: signup.shiftId,
    employeeId: signup.employeeId,
    status: signup.status,
    selectedAt: signup.selectedAt,
    confirmedAt: signup.confirmedAt,
  };
}

function remoteActor(
  employeeId: string,
): { companyId: string; employeeId: string } | { error: string } | null {
  if (!canUseFirestore()) return null;
  const session = getBookingSession();
  if (!session || session.role !== "EMPLOYEE") {
    return { error: "Sign in as an employee before changing a shift." };
  }
  if (employeeId !== session.employeeId) {
    return { error: "You can only change your own shifts." };
  }
  return { companyId: session.companyId, employeeId: session.employeeId };
}

function localScope(employeeId: string) {
  const session = getBookingSession();
  const companyId = session?.companyId ?? "local";
  return {
    companyId,
    memberCompanyId: companyId,
    employeeId,
    memberEmployeeId: session?.employeeId ?? employeeId,
  };
}

function localHeld(employeeId: string): HeldShift[] {
  const held: HeldShift[] = [];
  for (const signup of signups) {
    if (signup.employeeId !== employeeId) continue;
    if (signup.status !== "SELECTED" && signup.status !== "CONFIRMED") continue;
    const shift = shifts.find((item) => item.id === signup.shiftId);
    if (!shift || isPastShift(shift, new Date(), businessZone())) continue;
    const opening = openingFromShift(shift, 0);
    held.push({
      shiftId: shift.id,
      date: opening.date,
      startTime: opening.startTime,
      endTime: opening.endTime,
    });
  }
  return held;
}

registerScheduleBridge({
  load: replaceSchedule,
});

export function subscribeSchedule(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getScheduleSnapshot(): ScheduleSnapshot {
  return snapshot;
}

export function getShiftById(
  shiftId: string,
  state: ScheduleSnapshot = snapshot,
): Shift | undefined {
  return state.shifts.find((shift) => shift.id === shiftId);
}

export function getSignupForShift(
  shiftId: string,
  employeeId: string = getCurrentEmployeeId(),
  state: ScheduleSnapshot = snapshot,
): ShiftSignup | undefined {
  return state.signups.find(
    (signup) => signup.shiftId === shiftId && signup.employeeId === employeeId,
  );
}

function employeeOverlapsAssignment(employeeId: string, shift: Shift): boolean {
  const target = {
    date: calendarDayKey(shift.date),
    startTime: shift.startTime,
    endTime: shift.endTime,
  };
  return shifts.some((other) => {
    if (other.id === shift.id) return false;
    if (!(other.assigneeIds ?? []).includes(employeeId)) return false;
    return shiftsOverlap(target, {
      date: calendarDayKey(other.date),
      startTime: other.startTime,
      endTime: other.endTime,
    });
  });
}

function managerDenied(): { ok: false; reason: string } | null {
  if (!canUseFirestore()) return null;
  const session = getBookingSession();
  if (session?.role === "ADMIN") return null;
  return { ok: false, reason: "Only a manager can change the rota." };
}

export function createShifts(
  inputs: CreateShiftInput[],
): Promise<{ ok: true; created: Shift[] } | { ok: false; reason: string }> {
  return enqueue(async () => {
    const denied = managerDenied();
    if (denied) return denied;
    const uniqueInputs: CreateShiftInput[] = [];

    for (const input of inputs) {
      const alreadyListed = uniqueInputs.some((item) => isSameShiftSlot(item, input));
      const alreadySaved = shifts.some((shift) => isSameShiftSlot(shift, input));
      if (alreadyListed || alreadySaved) continue;
      if (inputHasPassed(input)) {
        return { ok: false, reason: "That shift would already be over. Pick a later day or time." };
      }
      uniqueInputs.push(input);
    }

    if (uniqueInputs.length === 0) return { ok: true, created: [] };

    const areas = knownAreas(getActiveCompany());
    const created = uniqueInputs.map((input, index) => ({
      id: `shift_${Date.now()}_${index}`,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      slots: input.slots,
      label: input.label?.trim() || null,
      area: cleanArea(input.area, areas),
      note: input.note?.trim() || null,
      positions: input.positions?.length ? [...input.positions] : null,
      assigneeIds: [] as string[],
      status: "draft" as const,
      createdAt: new Date().toISOString(),
    }));

    shifts = [...shifts, ...created];
    const saved = await commitMutation();
    if (!saved.ok) return saved;
    return { ok: true, created };
  });
}

export function updateShift(
  shiftId: string,
  input: CreateShiftInput,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  return enqueue(async () => {
  const denied = managerDenied();
  if (denied) return denied;
  const existing = getShiftById(shiftId);
  if (!existing) {
    return { ok: false, reason: "That shift is no longer available." };
  }
  if (isPastShift(existing, new Date(), businessZone())) {
    return { ok: false, reason: "This shift has already finished." };
  }

  if (inputHasPassed(input)) {
    return { ok: false, reason: "That shift would already be over. Pick a later day or time." };
  }

  const taken = coverageForShift(existing, signups).filled;
  if (input.slots < taken) {
    return {
      ok: false,
      reason: `${taken} ${taken === 1 ? "person is" : "people are"} already on this shift. Keep at least ${taken} spots.`,
    };
  }

  // People agreed to these hours, and their bookings are checked against them.
  if (isPublishedShift(existing) && taken > 0 && !isSameShiftTime(existing, input)) {
    return {
      ok: false,
      reason: "People are already on this shift. Take them off before you change its day or time.",
    };
  }

  const duplicate = shifts.some(
    (shift) => shift.id !== shiftId && isSameShiftSlot(shift, input),
  );
  if (duplicate) {
    return {
      ok: false,
      reason: "That area already has a shift on this day at these times.",
    };
  }

  const areas = knownAreas(getActiveCompany());
  shifts = shifts.map((shift) => {
    if (shift.id !== shiftId) return shift;
    return {
      ...shift,
      date: input.date,
      startTime: input.startTime,
      endTime: input.endTime,
      slots: input.slots,
      label: input.label?.trim() || null,
      area: cleanArea(input.area, areas),
      note: input.note?.trim() || null,
      positions: input.positions?.length ? [...input.positions] : null,
    };
  });
  return commitMutation();
  });
}

export function removeShift(
  shiftId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  return enqueue(async () => {
  const denied = managerDenied();
  if (denied) return denied;
  const shift = getShiftById(shiftId);
  if (!shift) return { ok: false, reason: "That shift is no longer available." };
  if (isPublishedShift(shift) && isPastShift(shift, new Date(), businessZone())) {
    return { ok: false, reason: "This shift has already finished." };
  }
  const companyId = managedCompanyId();
  if (companyId && isPublishedShift(shift)) {
    if (!(await closeOpeningRemote(companyId, shiftId))) {
      return { ok: false, reason: "Could not remove the shift. Check your connection and try again." };
    }
  }
  for (const employeeId of peopleOnShift(shift, signups)) {
    const released = await takeOff(shift, employeeId);
    if (!released.ok) return released;
  }

  shifts = shifts.filter((item) => item.id !== shiftId);
  return commitMutation();
  });
}

function managedCompanyId(): string | null {
  const session = getBookingSession();
  const company = getActiveCompany();
  if (!canUseFirestore() || !company || session?.role !== "ADMIN") return null;
  return session.companyId === company.id ? company.id : null;
}

/** Releases the person's booking on the server first, then in this device's copy. */
async function takeOff(
  shift: Shift,
  employeeId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const companyId = managedCompanyId();
  for (const signup of signups.filter(
    (item) => item.shiftId === shift.id && item.employeeId === employeeId,
  )) {
    if (companyId) {
      const removed = await removeSignupRemote(companyId, signup);
      if (!removed.ok) return removed;
    }
    rememberRemoval(signup);
    signups = signups.filter((item) => item.id !== signup.id);
  }
  if ((shift.assigneeIds ?? []).includes(employeeId)) {
    if (companyId && isPublishedShift(shift)) {
      const released = await releaseAssignmentRemote(companyId, employeeId, shift.id);
      if (!released.ok) return released;
    }
    const without = (ids?: string[] | null) => (ids ?? []).filter((id) => id !== employeeId);
    shifts = shifts.map((item) =>
      item.id === shift.id
        ? {
            ...item,
            assigneeIds: without(item.assigneeIds),
            confirmedAssigneeIds: without(item.confirmedAssigneeIds),
          }
        : item,
    );
  }
  return { ok: true };
}

function inputHasPassed(input: CreateShiftInput): boolean {
  return isPastShift({ id: "", ...input } as Shift, new Date(), businessZone());
}

function businessZone(): string {
  return getActiveCompany()?.timezone || DEFAULT_BUSINESS_TIMEZONE;
}

export function assignEmployee(
  shiftId: string,
  employeeId: string,
  options?: { acknowledgeWarnings?: boolean },
): Promise<{ ok: true } | { ok: false; reason: string; level: "block" | "warn"; warnings: string[] }> {
  return enqueue(async () => {
  const denied = managerDenied();
  if (denied) return { ...denied, level: "block", warnings: [] };
  const shift = getShiftById(shiftId);
  if (!shift) {
    return { ok: false, level: "block", warnings: [], reason: "That shift is no longer available." };
  }
  if (isPastShift(shift, new Date(), businessZone())) {
    return { ok: false, level: "block", warnings: [], reason: "This shift has already finished." };
  }
  if ((shift.assigneeIds ?? []).includes(employeeId)) return { ok: true };
  const company = getActiveCompany();
  const conflicts = assignmentConflicts({
    employeeId,
    employeeName: getEmployeeName(employeeId),
    person: company?.employees.find((employee) => employee.id === employeeId),
    shift,
    shifts,
    signups,
    availability: company?.availability,
    timeOff: company?.timeOff,
    rules: company?.availabilityRules,
  });
  if (conflicts.blockers.length > 0) {
    return {
      ok: false,
      level: "block",
      warnings: [],
      reason: conflicts.blockers.map((item) => item.reason).join(" "),
    };
  }
  const warningText = conflicts.warnings.map((item) => item.reason);
  if (warningText.length > 0 && !options?.acknowledgeWarnings) {
    return {
      ok: false,
      level: "warn",
      warnings: warningText,
      reason: warningText.join(" "),
    };
  }
  if (shift.status !== "draft" && canUseFirestore()) {
    const company = getActiveCompany();
    const session = getBookingSession();
    if (company && session?.role === "ADMIN" && session.companyId === company.id) {
      const saved = await assignEmployeeRemote(company.id, employeeId, shift.id);
      if (!saved.ok) {
        return { ok: false, level: "block", warnings: [], reason: saved.reason };
      }
    }
  }
  shifts = shifts.map((item) =>
    item.id === shiftId
      ? { ...item, assigneeIds: [...(item.assigneeIds ?? []), employeeId] }
      : item,
  );
  const mirrored = await commitMutation();
  if (!mirrored.ok) return { ok: false, level: "block", warnings: [], reason: mirrored.reason };
  return { ok: true };
  });
}

/** Takes someone off a shift, whether they chose it or were put on it. */
export function takeOffShift(
  shiftId: string,
  employeeId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  return enqueue(async () => {
    const denied = managerDenied();
    if (denied) return denied;
    const shift = getShiftById(shiftId);
    if (!shift) return { ok: false, reason: "That shift is no longer available." };
    if (isPublishedShift(shift) && isPastShift(shift, new Date(), businessZone())) {
      return { ok: false, reason: "This shift has already finished." };
    }
    const released = await takeOff(shift, employeeId);
    if (!released.ok) return released;
    return commitMutation();
  });
}

/** Takes the person off every shift, erases their records and ends their access. */
export function removeEmployee(
  employeeId: string,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  return enqueue(async () => {
    const denied = managerDenied();
    if (denied) return denied;
    return removeActiveEmployee(employeeId, () => {
      const without = (ids?: string[] | null) => (ids ?? []).filter((id) => id !== employeeId);
      signups.filter((signup) => signup.employeeId === employeeId).forEach(rememberRemoval);
      shifts = shifts.map((shift) => ({
        ...shift,
        assigneeIds: without(shift.assigneeIds),
        confirmedAssigneeIds: without(shift.confirmedAssigneeIds),
      }));
      signups = signups.filter((signup) => signup.employeeId !== employeeId);
      hours = hours.filter((entry) => entry.employeeId !== employeeId);
      return commitMutation();
    });
  });
}

export function publishWeek(
  weekStart: string,
): Promise<{ ok: true; published: number } | { ok: false; reason: string }> {
  return enqueue(async () => {
  const denied = managerDenied();
  if (denied) return denied;
  const start = weekStartKey(weekStart);
  const weekDrafts = shifts.filter(
    (shift) => weekStartKey(shift.date) === start && shift.status === "draft",
  );
  if (weekDrafts.length === 0) {
    return { ok: false, reason: "This week has no draft shifts to publish." };
  }
  const drafts = weekDrafts.filter((shift) => !isPastShift(shift, new Date(), businessZone()));
  if (drafts.length === 0) {
    return { ok: false, reason: "The drafts in this week are already over. Remove them or plan a later week." };
  }
  const draftIds = new Set(drafts.map((shift) => shift.id));
  if (canUseFirestore()) {
    const company = getActiveCompany();
    const session = getBookingSession();
    if (company && session?.role === "ADMIN" && session.companyId === company.id) {
      try {
        await syncShiftOpeningsRemote(company.id, drafts, signups, company.timezone, { fail: true });
      } catch {
        return {
          ok: false,
          reason: "Could not publish the week. Check your connection and try again.",
        };
      }
      for (const shift of drafts) {
        for (const employeeId of shift.assigneeIds ?? []) {
          const saved = await assignEmployeeRemote(company.id, employeeId, shift.id);
          if (!saved.ok) return { ok: false, reason: saved.reason };
        }
      }
    }
  }
  let published = 0;
  shifts = shifts.map((shift) => {
    if (!draftIds.has(shift.id) || shift.status !== "draft") return shift;
    published += 1;
    return { ...shift, status: "published" };
  });
  if (published === 0) {
    return { ok: false, reason: "This week has no draft shifts to publish." };
  }
  const saved = await commitMutation();
  if (!saved.ok) return saved;
  return { ok: true, published };
  });
}

export function copyPreviousWeek(
  weekStart: string,
): Promise<{ ok: true; created: number; skipped: number } | { ok: false; reason: string }> {
  return enqueue(async () => {
  const denied = managerDenied();
  if (denied) return denied;
  const result = duplicateWeek({
    source: shifts,
    targetWeek: weekStart,
    existing: shifts,
    createId: (index) => `shift_${Date.now()}_${index}`,
  });
  const upcoming = result.created.filter(
    (shift) => !isPastShift(shift, new Date(), businessZone()),
  );
  if (result.created.length > 0 && upcoming.length === 0) {
    return { ok: false, reason: "Those shifts would already be over. Open a later week and copy again." };
  }
  if (upcoming.length === 0) {
    return {
      ok: false,
      reason:
        result.skipped > 0
          ? "Those shifts are already on this week."
          : "Last week has no shifts to copy.",
    };
  }
  shifts = [...shifts, ...upcoming];
  const saved = await commitMutation();
  if (!saved.ok) return saved;
  return { ok: true, created: upcoming.length, skipped: result.skipped };
  });
}

function storedSignup(signup: ShiftSignup): BookedSignup {
  return {
    id: signup.id,
    shiftId: signup.shiftId,
    employeeId: signup.employeeId,
    status: signup.status,
    selectedAt: typeof signup.selectedAt === "string" ? signup.selectedAt : signup.selectedAt.toISOString(),
    confirmedAt:
      typeof signup.confirmedAt === "string"
        ? signup.confirmedAt
        : signup.confirmedAt instanceof Date
          ? signup.confirmedAt.toISOString()
          : null,
  };
}

async function applySavedSignup(
  signup: ShiftSignup,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  rememberSignup(signup);
  upsertSignup(signup);
  return commitMutation();
}

export async function selectShift(
  shiftId: string,
  employeeId: string = getCurrentEmployeeId(),
): Promise<ShiftWriteResult> {
  const listed = getShiftById(shiftId);
  if (listed && !isPublishedShift(listed)) {
    return { ok: false, reason: "That shift is not published yet." };
  }
  if (listed?.assigneeIds?.includes(employeeId)) {
    return { ok: false, reason: "You're already planned for this shift." };
  }
  if (
    listed &&
    !getSignupForShift(shiftId, employeeId) &&
    coverageForShift(listed, signups).open <= 0
  ) {
    return { ok: false, reason: "This shift is full." };
  }
  if (listed && employeeOverlapsAssignment(employeeId, listed)) {
    return { ok: false, reason: "That overlaps a shift you're already on." };
  }
  if (listed) {
    const company = getActiveCompany();
    const person = company?.employees.find((employee) => employee.id === employeeId);
    if (!getSignupForShift(shiftId, employeeId) && !worksInArea(person, listed)) {
      return { ok: false, reason: `This shift is for people who work in ${listed.area}. Ask your manager.` };
    }
    const conflicts = assignmentConflicts({
      employeeId,
      shift: listed,
      shifts,
      signups,
      availability: company?.availability,
      timeOff: company?.timeOff,
      rules: company?.availabilityRules,
    });
    const blocker = conflicts.blockers.find((item) => item.code !== "overlap");
    if (blocker) {
      return {
        ok: false,
        reason: blocker.reason
          .replace("This person has", "You have")
          .replace("This person asked", "You asked")
          .replace("This person said", "You said")
          .replace("This person did not", "You did not"),
      };
    }
  }
  const actor = remoteActor(employeeId);
  if (actor && "error" in actor) return { ok: false, reason: actor.error };
  if (actor) {
    // Finished shifts cannot overlap this one and must not use up the booking limit.
    const upcomingIds = new Set(
      shifts
        .filter((item) => !isPastShift(item, new Date(), businessZone()))
        .map((item) => item.id),
    );
    const knownIds = signups
      .filter((signup) => signup.employeeId === actor.employeeId && upcomingIds.has(signup.shiftId))
      .map((signup) => signup.id);
    const result = await bookShiftRemote(
      actor.companyId,
      actor.employeeId,
      shiftId,
      knownIds,
    );
    if (!result.ok) return result;
    if (result.signup) {
      const saved = await applySavedSignup(asSignup(result.signup));
      if (!saved.ok) return saved;
    }
    return result;
  }

  const shift = getShiftById(shiftId);
  if (!shift) return { ok: false, reason: "That shift is no longer available." };
  const session = getBookingSession();
  if (session && employeeId !== session.employeeId) {
    return { ok: false, reason: "You can only change your own shifts." };
  }
  const decision = decideBooking({
    ...localScope(employeeId),
    memberEmployeeId: employeeId,
    shiftId,
    now: Date.now(),
    opening: openingFromShift(shift, signupsForShift(signups, shiftId).length, businessZone()),
    signupExists: Boolean(getSignupForShift(shiftId, employeeId)),
    held: localHeld(employeeId).filter((item) => item.shiftId !== shiftId),
  });
  if (!decision.ok) return { ok: false, reason: decision.reason };
  const existing = getSignupForShift(shiftId, employeeId);
  if (decision.alreadyBooked) {
    return { ok: true, alreadyBooked: true, signup: existing ? storedSignup(existing) : null };
  }
  const signup: ShiftSignup = {
    id: decision.signupId,
    shiftId,
    employeeId,
    status: "SELECTED",
    selectedAt: decision.selectedAt,
    confirmedAt: null,
  };
  const saved = await applySavedSignup(signup);
  if (!saved.ok) return saved;
  return { ok: true, signup: storedSignup(signup) };
}

export async function leaveShift(
  shiftId: string,
  employeeId: string = getCurrentEmployeeId(),
): Promise<ShiftWriteResult> {
  const actor = remoteActor(employeeId);
  if (actor && "error" in actor) return { ok: false, reason: actor.error };
  if (actor) {
    const knownId = signups.find(
      (signup) => signup.shiftId === shiftId && signup.employeeId === actor.employeeId,
    )?.id;
    const result = await cancelShiftRemote(
      actor.companyId,
      actor.employeeId,
      shiftId,
      knownId,
    );
    if (!result.ok) return result;
    for (const signup of signups) {
      if (signup.shiftId === shiftId && signup.employeeId === employeeId) {
        rememberRemoval(signup);
      }
    }
    signups = signups.filter(
      (signup) => signup.shiftId !== shiftId || signup.employeeId !== employeeId,
    );
    const saved = await commitMutation();
    if (!saved.ok) return saved;
    return result;
  }

  const shift = getShiftById(shiftId);
  if (!shift) return { ok: false, reason: "That shift is no longer available." };
  const decision = decideCancellation({
    ...localScope(employeeId),
    memberEmployeeId: employeeId,
    shiftId,
    now: Date.now(),
    opening: openingFromShift(shift, signupsForShift(signups, shiftId).length, businessZone()),
    signupExists: Boolean(getSignupForShift(shiftId, employeeId)),
  });
  if (!decision.ok) return { ok: false, reason: decision.reason };
  for (const signup of signups) {
    if (signup.shiftId === shiftId && signup.employeeId === employeeId) {
      rememberRemoval(signup);
    }
  }
  signups = signups.filter(
    (signup) => signup.shiftId !== shiftId || signup.employeeId !== employeeId,
  );
  if (!decision.alreadyCancelled) {
    const saved = await commitMutation();
    if (!saved.ok) return saved;
  }
  return { ok: true, alreadyCancelled: decision.alreadyCancelled, signup: null };
}

export async function confirmShift(
  shiftId: string,
  employeeId: string = getCurrentEmployeeId(),
): Promise<ShiftWriteResult> {
  const actor = remoteActor(employeeId);
  if (actor && "error" in actor) return { ok: false, reason: actor.error };
  const planned = getShiftById(shiftId);
  if (
    planned &&
    !getSignupForShift(shiftId, employeeId) &&
    (planned.assigneeIds ?? []).includes(employeeId)
  ) {
    if (isPastShift(planned, new Date(), businessZone())) {
      return { ok: false, reason: "This shift has already finished." };
    }
    if (actor) {
      const saved = await confirmAssignmentRemote(actor.companyId, actor.employeeId, shiftId);
      if (!saved.ok) return saved;
    }
    shifts = shifts.map((item) =>
      item.id === shiftId
        ? {
            ...item,
            confirmedAssigneeIds: [...new Set([...(item.confirmedAssigneeIds ?? []), employeeId])],
          }
        : item,
    );
    const mirrored = await commitMutation();
    return mirrored.ok ? { ok: true, signup: null } : mirrored;
  }
  if (actor) {
    const knownId = signups.find(
      (signup) => signup.shiftId === shiftId && signup.employeeId === actor.employeeId,
    )?.id;
    const result = await confirmShiftRemote(
      actor.companyId,
      actor.employeeId,
      shiftId,
      knownId,
    );
    if (!result.ok) return result;
    if (result.signup) {
      const saved = await applySavedSignup(asSignup(result.signup));
      if (!saved.ok) return saved;
    }
    return result;
  }

  const shift = getShiftById(shiftId);
  const existing = getSignupForShift(shiftId, employeeId);
  const decision = decideConfirmation({
    ...localScope(employeeId),
    memberEmployeeId: employeeId,
    now: Date.now(),
    opening: shift ? openingFromShift(shift, signupsForShift(signups, shiftId).length, businessZone()) : null,
    signup: existing ? storedSignup(existing) : null,
  });
  if (!decision.ok) return { ok: false, reason: decision.reason };
  if (!existing || decision.alreadyConfirmed) {
    return { ok: true, signup: existing ? storedSignup(existing) : null };
  }
  const confirmed: ShiftSignup = {
    ...existing,
    status: "CONFIRMED",
    confirmedAt: new Date().toISOString(),
  };
  const saved = await applySavedSignup(confirmed);
  if (!saved.ok) return saved;
  return { ok: true, signup: storedSignup(confirmed) };
}

export function submitHours(
  input: SubmitHoursInput,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  return enqueue(async () => {
    const employeeId = input.employeeId ?? getCurrentEmployeeId();
    const shift = getShiftById(input.shiftId);
    if (!shift) return { ok: false, reason: "Shift not found." };
    if (!isPastShift(shift, new Date(), businessZone())) {
      return { ok: false, reason: "Enter hours after the shift ends." };
    }

    const onShift =
      Boolean(getSignupForShift(input.shiftId, employeeId)) ||
      (shift.assigneeIds ?? []).includes(employeeId);
    if (!onShift) {
      return { ok: false, reason: "You were not on this shift." };
    }
    if (hoursForSignup(hours, input.shiftId, employeeId)) {
      return { ok: false, reason: "Hours already entered for this shift." };
    }

    const entry: HoursEntry = {
      // One fixed id per person and shift, so the same hours can never be sent twice.
      id: signupDocumentId(employeeId, input.shiftId) ?? uniqueId("hours"),
      shiftId: input.shiftId,
      employeeId,
      startTime: input.startTime,
      endTime: input.endTime,
      note: input.note?.trim() || null,
      status: "SUBMITTED",
      submittedAt: new Date().toISOString(),
    };

    hours = [...hours, entry];
    return commitMutation();
  });
}

async function changeHours(
  entry: HoursEntry,
  change: HoursChange,
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const updated: HoursEntry = { ...entry, ...change };
  const session = getBookingSession();
  if (canUseFirestore()) {
    if (!session) return { ok: false, reason: "Sign in before changing hours." };
    const saved = await changeHoursRemote(session.companyId, entry, change);
    if (saved.ok) applySavedHours(updated);
    return saved;
  }
  hours = hours.map((item) => (item.id === entry.id ? updated : item));
  return commitMutation();
}

const HOURS_GONE = "These hours are no longer there.";

/** `seen` is the entry on screen. The save is refused if the hours changed since. */
export function editSentHours(
  seen: HoursEntry,
  input: { startTime: string; endTime: string; note?: string | null },
): Promise<{ ok: true } | { ok: false; reason: string }> {
  return enqueue(async () => {
    if (!hours.some((item) => item.id === seen.id)) return { ok: false, reason: HOURS_GONE };
    if (seen.employeeId !== getCurrentEmployeeId()) {
      return { ok: false, reason: "You can only change your own hours." };
    }
    const prepared = prepareHoursEdit(seen, input, new Date().toISOString());
    return prepared.ok ? changeHours(seen, prepared.change) : prepared;
  });
}

/** Approves the entry on screen, with the times the manager settled on. */
export function approveHours(
  seen: HoursEntry,
  input: { startTime: string; endTime: string; reviewNote?: string },
): Promise<{ ok: true } | { ok: false; reason: string }> {
  return enqueue(async () => {
    const denied = managerDenied();
    if (denied) return denied;
    if (!hours.some((item) => item.id === seen.id)) return { ok: false, reason: HOURS_GONE };
    const prepared = prepareHoursApproval(seen, input, new Date().toISOString());
    return prepared.ok ? changeHours(seen, prepared.change) : prepared;
  });
}
