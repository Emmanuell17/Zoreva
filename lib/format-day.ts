import { calendarDayKey } from "@/lib/shift-utils";

/** Day before month, Monday-first weeks and a 24-hour clock. */
const LOCALE = "en-GB";

export function formatDay(
  value: string | Date,
  options: Intl.DateTimeFormatOptions,
): string {
  // Read a stored `YYYY-MM-DD` as that day everywhere, not as midnight UTC.
  const [year, month, day] = calendarDayKey(value).split("-").map(Number);
  return new Date(year || 1970, (month || 1) - 1, day || 1)
    .toLocaleDateString(LOCALE, options)
    .replace(",", "");
}
