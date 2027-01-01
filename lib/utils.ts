import type { SignupStatus } from "@/types";
import { formatDay } from "@/lib/format-day";
import { calendarDayKey } from "@/lib/shift-utils";
import { civilDayNumber } from "@/lib/time/interval";

export function formatDate(date: Date | string): string {
  return formatDay(date, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatDayLabel(date: Date | string): string {
  const diffDays = daysFromNow(date);

  if (diffDays === 0) return "Today";
  if (diffDays === 1) return "Tomorrow";
  if (diffDays === -1) return "Yesterday";

  return formatDay(date, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

export function formatTimeRange(startTime: string, endTime: string): string {
  return `${startTime} – ${endTime}`;
}

export function getSignupStatusLabel(status: SignupStatus): string {
  return status === "CONFIRMED" ? "Confirmed" : "Not confirmed";
}

export function cn(
  ...classes: Array<string | false | null | undefined>
): string {
  return classes.filter(Boolean).join(" ");
}

/** Whole calendar days from today. Negative for days that have passed. */
export function daysFromNow(date: Date | string): number {
  const day = civilDayNumber(calendarDayKey(date)) ?? 0;
  const today = civilDayNumber(calendarDayKey(new Date())) ?? 0;
  return day - today;
}
