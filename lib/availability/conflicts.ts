import { resolveAvailabilityRules, type AvailabilityRules } from "@/lib/availability/rules";
import { assignmentBlockReason } from "@/lib/rota/week";
import { calendarDayKey } from "@/lib/shift-utils";
import { worksInArea } from "@/lib/shifts/areas";
import {
  civilInterval,
  intervalContains,
  intervalsOverlap,
  weekdayForDate,
  wholeDaysInterval,
  type CivilInterval,
} from "@/lib/time/interval";
import type { AvailabilityWindow, Shift, ShiftSignup, TimeOffRequest, User } from "@/types";

export type ScheduleConflict = {
  code: "area" | "overlap" | "time-off" | "pending-time-off" | "unavailable" | "outside-availability";
  level: "block" | "warn";
  reason: string;
};

function dateFromCivilDay(day: number): string {
  const utc = new Date(day * 86_400_000);
  const year = utc.getUTCFullYear();
  const month = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const date = String(utc.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${date}`;
}

function shiftSpan(shift: Pick<Shift, "date" | "startTime" | "endTime">): CivilInterval | null {
  return civilInterval(calendarDayKey(shift.date), shift.startTime, shift.endTime);
}

/** Days whose windows can reach this span. The day before counts: its window may run past midnight. */
function daysReaching(span: CivilInterval): string[] {
  const first = Math.floor(span.start / (24 * 60)) - 1;
  const last = Math.floor((span.end - 1) / (24 * 60));
  return Array.from({ length: last - first + 1 }, (_, index) => dateFromCivilDay(first + index));
}

function timeOffSpan(request: TimeOffRequest): CivilInterval | null {
  if (request.startDate === request.endDate && request.startTime && request.endTime) {
    return civilInterval(request.startDate, request.startTime, request.endTime);
  }
  return wholeDaysInterval(request.startDate, request.endDate);
}

function windowsForDay(
  windows: AvailabilityWindow[],
  employeeId: string,
  date: string,
): AvailabilityWindow[] {
  const own = windows.filter((window) => window.employeeId === employeeId && window.available);
  const dated = own.filter((window) => window.kind === "date" && window.date === date);
  if (dated.length > 0) return dated;
  const weekday = weekdayForDate(date);
  return own.filter((window) => window.kind === "recurring" && window.weekday === weekday);
}

function coveredByAvailability(
  windows: AvailabilityWindow[],
  employeeId: string,
  span: CivilInterval,
): boolean {
  const spans = daysReaching(span)
    .flatMap((date) =>
      windowsForDay(windows, employeeId, date).map((window) =>
        civilInterval(date, window.startTime, window.endTime),
      ),
    )
    .filter((item): item is CivilInterval => Boolean(item))
    .sort((a, b) => a.start - b.start);
  const merged: CivilInterval[] = [];
  for (const item of spans) {
    const last = merged[merged.length - 1];
    if (!last || item.start > last.end) merged.push({ ...item });
    else last.end = Math.max(last.end, item.end);
  }
  return merged.some((item) => intervalContains(item, span));
}

function unavailableOverlaps(
  windows: AvailabilityWindow[],
  employeeId: string,
  span: CivilInterval,
): boolean {
  return windows.some((window) => {
    if (window.employeeId !== employeeId || window.available) return false;
    const dates =
      window.kind === "date"
        ? window.date
          ? [window.date]
          : []
        : daysReaching(span).filter((date) => weekdayForDate(date) === window.weekday);
    return dates.some((date) => {
      const blocked = civilInterval(date, window.startTime, window.endTime);
      return Boolean(blocked && intervalsOverlap(span, blocked));
    });
  });
}

export function assignmentConflicts(input: {
  employeeId: string;
  employeeName?: string;
  /** Pass the person to warn when the shift is outside the areas they work in. */
  person?: Pick<User, "areas">;
  shift: Shift;
  shifts: Shift[];
  signups: ShiftSignup[];
  availability?: AvailabilityWindow[];
  timeOff?: TimeOffRequest[];
  rules?: Partial<AvailabilityRules> | null;
}): { blockers: ScheduleConflict[]; warnings: ScheduleConflict[] } {
  const rules = resolveAvailabilityRules(input.rules);
  const name = input.employeeName?.trim() || "This person";
  const blockers: ScheduleConflict[] = [];
  const warnings: ScheduleConflict[] = [];
  const push = (level: "block" | "warn" | "ignore", conflict: Omit<ScheduleConflict, "level">) => {
    if (level === "ignore") return;
    const item = { ...conflict, level };
    if (level === "block") blockers.push(item);
    else warnings.push(item);
  };

  const overlap = assignmentBlockReason(input.employeeId, input.shift, input.shifts, input.signups);
  if (overlap) push(rules.overlappingShift, { code: "overlap", reason: overlap });

  if (!worksInArea(input.person, input.shift)) {
    push("warn", { code: "area", reason: `${name} does not usually work in ${input.shift.area}.` });
  }

  const span = shiftSpan(input.shift);
  if (!span) {
    blockers.push({
      code: "overlap",
      level: "block",
      reason: "Enter a valid start and end time before assigning someone.",
    });
    return { blockers, warnings };
  }

  for (const request of input.timeOff ?? []) {
    if (request.employeeId !== input.employeeId || request.status === "rejected") continue;
    const off = timeOffSpan(request);
    if (!off || !intervalsOverlap(span, off)) continue;
    if (request.status === "approved") {
      push(rules.approvedTimeOff, {
        code: "time-off",
        reason: `${name} has approved time off during this shift.`,
      });
    } else {
      push(rules.pendingTimeOff, {
        code: "pending-time-off",
        reason: `${name} asked for time off during this shift. It is still waiting for a decision.`,
      });
    }
  }

  if (unavailableOverlaps(input.availability ?? [], input.employeeId, span)) {
    push(rules.declaredUnavailable, {
      code: "unavailable",
      reason: `${name} said they cannot work at this time.`,
    });
  }

  const declared = (input.availability ?? []).some(
    (window) => window.employeeId === input.employeeId && window.available,
  );
  if (declared) {
    const covered = coveredByAvailability(input.availability ?? [], input.employeeId, span);
    if (!covered) {
      push(rules.outsideSubmittedAvailability, {
        code: "outside-availability",
        reason: `${name} did not say they can work these hours.`,
      });
    }
  }

  return { blockers, warnings };
}
