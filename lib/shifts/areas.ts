import { OTHER_VENUE, venueById } from "@/lib/company/venues";
import type { Company } from "@/types";

export const MAX_AREA_LENGTH = 40;

/** "Kitchen" and " kitchen " are the same place. */
export function areaKey(area: string | null | undefined): string {
  return (area ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}

export function uniqueAreas(areas: Array<string | null | undefined>): string[] {
  const byKey = new Map<string, string>();
  for (const area of areas) {
    const key = areaKey(area);
    if (key && !byKey.has(key)) byKey.set(key, (area ?? "").trim().replace(/\s+/g, " "));
  }
  return [...byKey.values()];
}

/** Areas the company already uses, then the usual ones for its kind of venue. */
export function knownAreas(
  company: Pick<Company, "venueType" | "shiftTemplates" | "shifts"> | null,
): string[] {
  return uniqueAreas([
    ...(company?.shiftTemplates ?? []).map((template) => template.area),
    ...(company?.shifts ?? []).map((shift) => shift.area),
    ...(venueById(company?.venueType ?? "") ?? OTHER_VENUE).areas,
  ]);
}

/** Keeps one spelling per area, so a typed "kitchen" joins the existing "Kitchen". */
export function cleanArea(area: string | null | undefined, known: string[]): string | null {
  const key = areaKey(area);
  if (!key) return null;
  return (
    known.find((item) => areaKey(item) === key) ??
    (area ?? "").trim().replace(/\s+/g, " ").slice(0, MAX_AREA_LENGTH)
  );
}

/** How a shift is named on screen, for example "Kitchen · Dinner". */
export function shiftName(shift: { area?: string | null; label?: string | null }): string | null {
  return uniqueAreas([shift.area, shift.label]).join(" · ") || null;
}
