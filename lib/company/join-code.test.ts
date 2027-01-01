import assert from "node:assert/strict";
import test from "node:test";
import { joinReturnPath } from "@/lib/company/join-code";

test("anyone with a join code or link signs in to join, never as a manager", () => {
  assert.equal(joinReturnPath("/join/ABCDE23456", ""), "/join/ABCDE23456");
  assert.equal(joinReturnPath("/join/ABCDE23456", "ZZZZZ99999"), "/join/ABCDE23456");
  assert.equal(joinReturnPath(null, "ABCDE23456"), "/join/ABCDE23456");
  assert.equal(joinReturnPath("/join", "ABCDE23456"), "/join/ABCDE23456");
  assert.equal(joinReturnPath("/join", ""), "/join");
});

test("people without a join code still choose their role", () => {
  for (const next of [null, "/admin", "/employee", "/joinery", "//join/x"]) {
    assert.equal(joinReturnPath(next, ""), null);
  }
});
