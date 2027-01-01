import assert from "node:assert/strict";
import test from "node:test";
import { assignmentConflicts } from "@/lib/availability/conflicts";
import { openingFromShift, openingWrite } from "@/lib/shifts/booking";
import { cleanArea, knownAreas, personAreaNames, shiftName, worksInArea } from "@/lib/shifts/areas";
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

test("people pick shifts in their own areas, and anywhere when none are set", () => {
  const cook = { areas: ["kitchen"] };
  assert.equal(worksInArea(cook, { area: "Kitchen" }), true);
  assert.equal(worksInArea(cook, { area: "Floor" }), false);
  assert.equal(worksInArea(cook, { area: null }), true);
  assert.equal(worksInArea({ areas: [] }, { area: "Floor" }), true);
  assert.equal(worksInArea(undefined, { area: "Floor" }), true);
  assert.equal(personAreaNames({ areas: ["kitchen", "roof bar"] }, ["Kitchen"]), "Kitchen, Roof bar");
  assert.equal(personAreaNames({ areas: [] }, []), null);
});

test("a manager is warned, not stopped, when placing someone outside their areas", () => {
  const shift: Shift = { ...dinner, id: "s", slots: 2, area: "Floor" };
  const check = (areas: string[]) =>
    assignmentConflicts({ employeeId: "sam", person: { areas }, shift, shifts: [shift], signups: [] });
  assert.deepEqual(check(["kitchen"]).warnings.map((item) => item.code), ["area"]);
  assert.deepEqual(check(["kitchen"]).blockers, []);
  assert.deepEqual(check(["floor"]).warnings, []);
});

test("the bookable record carries the area in the form the rules compare", () => {
  const shift = { ...dinner, id: "s", slots: 2 };
  assert.equal(openingWrite(openingFromShift({ ...shift, area: " Roof  Bar " }, 0)).area, "roof bar");
  assert.equal("area" in openingWrite(openingFromShift(shift, 0)), false);
});
