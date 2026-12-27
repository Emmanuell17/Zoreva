import assert from "node:assert/strict";
import test from "node:test";
import { cleanArea, knownAreas, shiftName } from "@/lib/shifts/areas";
import { duplicateWeek } from "@/lib/rota/week";
import { isSameShiftSlot, isSameShiftTime } from "@/lib/shift-utils";
import type { Shift } from "@/types";

const dinner = { date: "2026-11-06", startTime: "17:00", endTime: "23:00" };

test("two areas can have a shift at the same time, one area cannot have it twice", () => {
  assert.equal(isSameShiftSlot({ ...dinner, area: "Kitchen" }, { ...dinner, area: "Floor" }), false);
  assert.equal(isSameShiftSlot({ ...dinner, area: "Kitchen" }, { ...dinner, area: " kitchen" }), true);
  assert.equal(isSameShiftSlot(dinner, { ...dinner, area: null }), true);
  assert.equal(isSameShiftTime({ ...dinner, area: "Kitchen" }, { ...dinner, area: "Floor" }), true);
});

test("copying a week keeps every area", () => {
  const source: Shift[] = ["Kitchen", "Floor"].map((area) => ({ ...dinner, id: area, area, slots: 2 }));
  const first = duplicateWeek({ source, targetWeek: "2026-11-09" });
  assert.deepEqual(first.created.map((shift) => shift.area), ["Kitchen", "Floor"]);
  const again = duplicateWeek({ source, targetWeek: "2026-11-09", existing: first.created });
  assert.equal(again.skipped, 2);
});

test("areas keep one spelling and include what the company already uses", () => {
  const known = knownAreas({
    venueType: "restaurant",
    shiftTemplates: [],
    shifts: [{ ...dinner, id: "a", slots: 1, area: "Terrace" }],
  });
  assert.equal(known[0], "Terrace");
  assert.ok(known.includes("Kitchen"));
  assert.equal(cleanArea("  KITCHEN ", known), "Kitchen");
  assert.equal(cleanArea("Roof  bar", known), "Roof bar");
  assert.equal(cleanArea("  ", known), null);
});

test("a shift is named by area and label without repeating itself", () => {
  assert.equal(shiftName({ area: "Kitchen", label: "Dinner" }), "Kitchen · Dinner");
  assert.equal(shiftName({ area: "Bar", label: "bar" }), "Bar");
  assert.equal(shiftName({ label: null }), null);
});
