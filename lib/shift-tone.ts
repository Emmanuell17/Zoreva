import { clockMinutes } from "@/lib/time/interval";

export type ShiftTone = "morning" | "afternoon" | "night";

/** Morning from 04:00, afternoon from 12:00, night from 18:00. */
export function shiftTone(startTime: string): ShiftTone {
  const minutes = clockMinutes(startTime) ?? 0;
  if (minutes >= 4 * 60 && minutes < 12 * 60) return "morning";
  if (minutes >= 12 * 60 && minutes < 18 * 60) return "afternoon";
  return "night";
}

export const toneBlock: Record<ShiftTone, string> = {
  morning: "bg-morning text-foreground",
  afternoon: "bg-afternoon text-foreground",
  night: "bg-night text-white",
};

export const toneHatched: Record<ShiftTone, string> = {
  morning: "hatched border-[#d9a100] bg-surface text-foreground [--hatch:var(--morning)]",
  afternoon: "hatched border-[#4b9dd0] bg-surface text-foreground [--hatch:var(--afternoon)]",
  night: "hatched border-night bg-surface text-foreground [--hatch:#a49be0]",
};
