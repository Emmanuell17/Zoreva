import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { localWorkforceChecks } from "@/lib/workforce/local-checks";
import { isAllowedWorkforceFile, parseWorkforceFile } from "@/lib/workforce/parse";

test("only small CSV files are accepted", () => {
  assert.equal(isAllowedWorkforceFile({ name: "Rota.CSV", size: 100 }), null);
  for (const name of ["rota.xlsx", "rota.xls", "rota.csv.xlsx", "rota"]) {
    assert.match(isAllowedWorkforceFile({ name, size: 100 }) ?? "", /CSV/);
  }
  assert.match(isAllowedWorkforceFile({ name: "rota.csv", size: 500 * 1024 + 1 }) ?? "", /500 KB/);
  assert.ok(isAllowedWorkforceFile({ name: "rota.csv", size: 0 }));
});

test("an Excel file renamed to .csv is refused", () => {
  const zip = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x0a, 0x41]);
  assert.throws(() => parseWorkforceFile(zip, "rota.csv"), /not a CSV/);
});

test("quoted commas, quotes and line breaks stay inside their cell", () => {
  const bytes = new TextEncoder().encode('Name,Note\r\n"Chen, Sam","said ""yes""\nthen left"\r\n');
  const table = parseWorkforceFile(bytes, "rota.csv");
  assert.deepEqual(table.rows[0].values, { name: "Chen, Sam", note: 'said "yes"\nthen left' });
});

test("the sample roster is accepted and has problems to find", () => {
  const bytes = readFileSync("public/samples/sample-roster.csv");
  assert.equal(isAllowedWorkforceFile({ name: "sample-roster.csv", size: bytes.length }), null);
  const findings = localWorkforceChecks(parseWorkforceFile(bytes, "sample-roster.csv"));
  assert.ok(findings.missingInformation.length > 0);
  assert.ok(findings.inconsistentRecords.length > 0);
  assert.ok(findings.staffingIssues.length > 0);
});
