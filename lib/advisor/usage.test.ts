import assert from "node:assert/strict";
import test from "node:test";
import { ADVISOR_DAILY_LIMIT } from "@/lib/advisor/limits";
import { takeAdvisorUse, type UsageIo } from "@/lib/advisor/usage";

const DAY = 24 * 60 * 60 * 1000;

function memory(clock = { now: 20_000 * DAY }) {
  let data: Record<string, number> | null = null;
  const io: UsageIo = {
    async read() {
      return data;
    },
    // The same check as the advisorUsage rule.
    async write(fields) {
      const next = data?.day === fields.day ? data.count + 1 : 1;
      if (fields.count !== next) return "refused";
      data = fields;
      return "saved";
    },
    now: () => clock.now,
  };
  return { io, clock, count: () => data?.count };
}

test("the Advisor stops at the daily limit and starts again the next day", async () => {
  const store = memory();
  for (let index = 0; index < ADVISOR_DAILY_LIMIT; index += 1) {
    assert.equal(await takeAdvisorUse(store.io), true);
  }
  assert.equal(await takeAdvisorUse(store.io), false);
  assert.equal(store.count(), ADVISOR_DAILY_LIMIT);
  store.clock.now += DAY;
  assert.equal(await takeAdvisorUse(store.io), true);
  assert.equal(store.count(), 1);
});

test("uploads at the same moment are each counted", async () => {
  const store = memory();
  const results = await Promise.all([1, 2, 3].map(() => takeAdvisorUse(store.io)));
  assert.deepEqual(results, [true, true, true]);
  assert.equal(store.count(), 3);
});

test("a count that cannot be saved stops the analysis", async () => {
  const store = memory();
  await assert.rejects(takeAdvisorUse({ ...store.io, write: async () => "refused" }));
  await assert.rejects(
    takeAdvisorUse({
      ...store.io,
      read: async () => {
        throw new Error("offline");
      },
    }),
  );
});
