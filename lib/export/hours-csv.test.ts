import assert from "node:assert/strict";
import test from "node:test";
import { hoursCsv, type HoursRow } from "@/lib/export/hours-csv";

const row = (patch: Partial<HoursRow> = {}): HoursRow => ({
  name: "Aoife Byrne",
  email: "aoife@example.com",
  date: "2026-11-02",
  area: "Kitchen",
  plannedStart: "22:00",
  plannedEnd: "06:00",
  workedStart: "22:00",
  workedEnd: "05:30",
  hours: 7.5,
  note: "",
  ...patch,
});

test("the separator follows the decimal mark so Excel splits the columns", () => {
  assert.match(hoursCsv([row()], ","), /^Name;Email;Date;/);
  assert.match(hoursCsv([row()], ","), /;05:30;7,50;$/);
  assert.match(hoursCsv([row()], "."), /,05:30,7\.50,$/);
});

test("text from staff cannot become a formula or break the row", () => {
  const csv = hoursCsv([row({ name: "=HYPERLINK(1)", note: 'late, "bus"\nstrike' })], ".");
  assert.ok(csv.includes("'=HYPERLINK(1)"));
  assert.ok(csv.endsWith('"late, ""bus""\nstrike"'));
});
