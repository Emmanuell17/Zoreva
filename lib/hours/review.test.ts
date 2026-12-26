import assert from "node:assert/strict";
import test from "node:test";
import { prepareHoursApproval, prepareHoursEdit, timesBeforeCorrection } from "@/lib/hours/review";
import type { HoursEntry } from "@/types";

const NOW = "2026-11-03T08:00:00.000Z";
const sent: HoursEntry = {
  id: "sam~shift",
  shiftId: "shift",
  employeeId: "sam",
  startTime: "09:00",
  endTime: "17:00",
  note: null,
  status: "SUBMITTED",
  submittedAt: "2026-11-02T18:00:00.000Z",
};

function approve(entry: HoursEntry, startTime: string, endTime: string): HoursEntry {
  const prepared = prepareHoursApproval(entry, { startTime, endTime }, NOW);
  assert.ok(prepared.ok);
  return { ...entry, ...prepared.change };
}

test("approving hours as sent is not shown as a correction", () => {
  const approved = approve(sent, "09:00", "17:00");
  assert.equal(approved.status, "APPROVED");
  assert.equal(timesBeforeCorrection(approved), null);
});

test("correcting twice keeps the times the employee first sent", () => {
  const twice = approve(approve(sent, "09:30", "17:00"), "09:30", "16:30");
  assert.equal(twice.endTime, "16:30");
  assert.deepEqual(timesBeforeCorrection(twice), { startTime: "09:00", endTime: "17:00" });
  assert.equal(timesBeforeCorrection(approve(twice, "09:00", "17:00")), null);
});

test("employees can change sent hours only until they are approved", () => {
  const times = { startTime: "09:00", endTime: "18:00" };
  assert.ok(prepareHoursEdit(sent, times, NOW).ok);
  assert.equal(prepareHoursEdit(approve(sent, "09:00", "17:00"), times, NOW).ok, false);
});

test("empty or equal times are refused", () => {
  assert.equal(prepareHoursEdit(sent, { startTime: "", endTime: "17:00" }, NOW).ok, false);
  assert.equal(prepareHoursApproval(sent, { startTime: "09:00", endTime: "09:00" }, NOW).ok, false);
});
