"use client";

import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingState } from "@/components/ui/loading-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useCompany } from "@/hooks/use-company";
import { useInitialLoading } from "@/hooks/use-initial-loading";
import { useSchedule } from "@/hooks/use-schedule";
import { hoursCsv } from "@/lib/export/hours-csv";
import { getEmployeeName } from "@/lib/services";
import { calendarDayKey, formatHourCount, hoursBetween } from "@/lib/shift-utils";
import { formatDayLabel, formatTimeRange } from "@/lib/utils";

export function AdminHoursPanel() {
  const loading = useInitialLoading();
  const company = useCompany();
  const { shifts, hours } = useSchedule();

  const entries = hours
    .flatMap((entry) => {
      const shift = shifts.find((item) => item.id === entry.shiftId);
      return shift ? [{ entry, shift }] : [];
    })
    .sort(
      (a, b) =>
        new Date(b.entry.submittedAt).getTime() - new Date(a.entry.submittedAt).getTime(),
    );

  function downloadCsv() {
    const rows = [...entries]
      .sort((a, b) => calendarDayKey(a.shift.date).localeCompare(calendarDayKey(b.shift.date)))
      .map(({ entry, shift }) => ({
        name: getEmployeeName(entry.employeeId),
        email: company?.employees.find((person) => person.id === entry.employeeId)?.email ?? "",
        date: calendarDayKey(shift.date),
        plannedStart: shift.startTime,
        plannedEnd: shift.endTime,
        workedStart: entry.startTime,
        workedEnd: entry.endTime,
        hours: hoursBetween(entry.startTime, entry.endTime),
        note: entry.note ?? "",
      }));
    const decimalMark = (1.5).toLocaleString().includes(",") ? "," : ".";
    // The mark at the start tells Excel the file is UTF-8, so names keep their accents.
    const file = new Blob(["\uFEFF", hoursCsv(rows, decimalMark)], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(file);
    link.download = `zoreva-hours-${calendarDayKey(new Date())}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  return (
    <div>
      <PageHeader
        title="Hours"
        description="What people worked, next to what was planned."
      />

      {!loading && entries.length > 0 ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">
            Hours stay here for five weeks. Download them before you run payroll.
          </p>
          <Button variant="secondary" onClick={downloadCsv}>
            Download for payroll
          </Button>
        </div>
      ) : null}

      {loading ? (
        <LoadingState variant="cards" rows={3} label="Loading hours" />
      ) : entries.length === 0 ? (
        <div className="rounded-md border border-border bg-surface">
          <EmptyState
            title="No hours yet"
            description="When employees enter hours, they will show up here."
          />
        </div>
      ) : (
        <>
          <ul className="grid gap-3 md:hidden">
            {entries.map(({ entry, shift }) => {
              const scheduled = formatTimeRange(shift.startTime, shift.endTime);
              const worked = formatTimeRange(entry.startTime, entry.endTime);

              return (
                <li
                  key={entry.id}
                  className="rounded-md border border-border bg-surface px-4 py-3.5"
                >
                  <p className="text-sm font-medium text-foreground">
                    {getEmployeeName(entry.employeeId)}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatDayLabel(shift.date)} · {shift.label ?? "Shift"}
                  </p>
                  <p className="mt-2 text-xs text-muted">
                    Scheduled {scheduled} · Entered {worked}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    {formatHourCount(hoursBetween(entry.startTime, entry.endTime))}{" "}
                    entered
                  </p>
                  {entry.note ? (
                    <p className="mt-2 text-xs text-muted">{entry.note}</p>
                  ) : null}
                </li>
              );
            })}
          </ul>

          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Employee</TableHead>
                  <TableHead>Day</TableHead>
                  <TableHead>Scheduled</TableHead>
                  <TableHead>Entered</TableHead>
                  <TableHead>Hours</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.map(({ entry, shift }) => {

                  return (
                    <TableRow key={entry.id}>
                      <TableCell className="font-medium text-foreground">
                        {getEmployeeName(entry.employeeId)}
                        {entry.note ? (
                          <p className="mt-1 text-xs font-normal text-muted">
                            {entry.note}
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell>{formatDayLabel(shift.date)}</TableCell>
                      <TableCell>
                        {formatTimeRange(shift.startTime, shift.endTime)}
                      </TableCell>
                      <TableCell>
                        {formatTimeRange(entry.startTime, entry.endTime)}
                      </TableCell>
                      <TableCell>
                        {formatHourCount(
                          hoursBetween(entry.startTime, entry.endTime),
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
