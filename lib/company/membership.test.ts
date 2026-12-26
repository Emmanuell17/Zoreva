import assert from "node:assert/strict";
import test from "node:test";
import { accountIdForEmployee, isJoinedMember, withoutDeparted } from "@/lib/company/membership";
import type { Shift, User } from "@/types";

const person = (id: string, leftAt?: string): User => ({
  id, name: id, email: "", role: "EMPLOYEE", createdAt: "2026-10-26T00:00:00.000Z", ...(leftAt ? { leftAt } : {}),
});

test("the account id comes only from an employee of that company", () => {
  assert.equal(accountIdForEmployee("co1_a_b", "co1"), "a_b");
  assert.equal(accountIdForEmployee("co2_abc", "co1"), null);
  assert.equal(accountIdForEmployee("co1_emp_3", "co1"), null);
  assert.equal(accountIdForEmployee("co1_", "co1"), null);
});

test("someone who left cannot be planned and drops out of drafts", () => {
  const left = person("co1_a", "2026-11-01T00:00:00.000Z");
  assert.equal(isJoinedMember(left, "co1"), false);
  assert.equal(isJoinedMember(person("co1_b"), "co1"), true);
  const shift = { id: "s", date: "2026-11-02", startTime: "09:00", endTime: "17:00", slots: 2, assigneeIds: ["co1_a", "co1_b"] } as Shift;
  assert.deepEqual(withoutDeparted([shift], [left, person("co1_b")])[0].assigneeIds, ["co1_b"]);
});
