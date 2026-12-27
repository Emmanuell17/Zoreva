import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import test from "node:test";
import { OTHER_VENUE, VENUES } from "@/lib/company/venues";
import { hasFieldErrors, validateRequired, validateSlots, validateTimeRange } from "@/lib/validation";

test("every venue has a photo and an id the database rules accept", () => {
  for (const venue of VENUES) {
    assert.match(venue.id, /^[a-z-]{1,30}$/);
    assert.ok(existsSync(`public/venues/${venue.id}.webp`), venue.id);
  }
});

test("venue shifts are valid, and no area has the same times twice, because the second would be skipped", () => {
  for (const { id, shifts, areas } of [...VENUES, OTHER_VENUE]) {
    assert.ok(shifts.length > 0 && shifts.length <= 6, id);
    for (const item of shifts) {
      const errors = {
        ...validateTimeRange(item.startTime, item.endTime),
        name: validateRequired(item.name, "Name"),
        slots: validateSlots(String(item.slots)),
      };
      assert.equal(hasFieldErrors(errors), false, `${id} ${item.name}`);
    }
    for (const item of shifts) assert.ok(!item.area || areas.includes(item.area), `${id} ${item.area}`);
    const times = shifts.map((item) => `${item.area} ${item.startTime}-${item.endTime}`);
    assert.equal(new Set(times).size, times.length, id);
  }
});
