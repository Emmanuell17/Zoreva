import { hasFieldErrors, validateOptionalNote, validateTimeRange } from "@/lib/validation";
import type { HoursEntry } from "@/types";

export type HoursChange = Partial<Omit<HoursEntry, "id" | "shiftId" | "employeeId">>;

type Prepared = { ok: true; change: HoursChange } | { ok: false; reason: string };

function invalidInput(startTime: string, endTime: string, note: string): string | null {
  const errors = { ...validateTimeRange(startTime, endTime), note: validateOptionalNote(note) };
  if (!hasFieldErrors(errors)) return null;
  return errors.startTime ?? errors.endTime ?? errors.note ?? null;
}

/** Employees can fix what they sent until the manager approves it. */
export function prepareHoursEdit(
  entry: HoursEntry,
  input: { startTime: string; endTime: string; note?: string | null },
  now: string,
): Prepared {
  if (entry.status === "APPROVED") {
    return { ok: false, reason: "Your manager already approved these hours. Ask them to correct them." };
  }
  const note = input.note?.trim() ?? "";
  const invalid = invalidInput(input.startTime, input.endTime, note);
  if (invalid) return { ok: false, reason: invalid };
  return {
    ok: true,
    change: { startTime: input.startTime, endTime: input.endTime, note, submittedAt: now },
  };
}

/** Approves hours as sent, or with corrected times. Approved hours can be corrected again. */
export function prepareHoursApproval(
  entry: HoursEntry,
  input: { startTime: string; endTime: string; reviewNote?: string },
  now: string,
): Prepared {
  const reviewNote = input.reviewNote?.trim() ?? "";
  const invalid = invalidInput(input.startTime, input.endTime, reviewNote);
  if (invalid) return { ok: false, reason: invalid };
  return {
    ok: true,
    change: {
      status: "APPROVED",
      startTime: input.startTime,
      endTime: input.endTime,
      sentStartTime: entry.sentStartTime ?? entry.startTime,
      sentEndTime: entry.sentEndTime ?? entry.endTime,
      reviewNote,
      reviewedAt: now,
    },
  };
}

/** The times the employee sent, when the manager approved different ones. */
export function timesBeforeCorrection(
  entry: HoursEntry,
): { startTime: string; endTime: string } | null {
  if (!entry.sentStartTime || !entry.sentEndTime) return null;
  if (entry.sentStartTime === entry.startTime && entry.sentEndTime === entry.endTime) return null;
  return { startTime: entry.sentStartTime, endTime: entry.sentEndTime };
}
