"use client";

import { useRef, useState } from "react";
import { CorrectHours } from "@/components/admin/correct-hours";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingState } from "@/components/ui/loading-state";
import { Notice } from "@/components/ui/notice";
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
import { timesBeforeCorrection } from "@/lib/hours/review";
import { getEmployeeName } from "@/lib/services";
import { approveHours } from "@/lib/services/schedule";
import { calendarDayKey, formatHourCount, hoursBetween } from "@/lib/shift-utils";
import { shiftName } from "@/lib/shifts/areas";
import { formatDayLabel, formatTimeRange } from "@/lib/utils";
import type { HoursEntry, Shift } from "@/types";

export function AdminHoursPanel() {
  const loading = useInitialLoading();
  const company = useCompany();
  const { shifts, hours } = useSchedule();
  const [correcting, setCorrecting] = useState<{ entry: HoursEntry; shift: Shift } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const approveLock = useRef(false);

  const entries = hours
    .flatMap((entry) => {
      const shift = shifts.find((item) => item.id === entry.shiftId);
      return shift ? [{ entry, shift }] : [];
    })
    .sort(
      (a, b) =>
        Number(a.entry.status === "APPROVED") - Number(b.entry.status === "APPROVED") ||
        new Date(b.entry.submittedAt).getTime() - new Date(a.entry.submittedAt).getTime(),
    );

  const approved = entries.filter(({ entry }) => entry.status === "APPROVED");
  const waiting = entries.length - approved.length;

  async function approve(entry: HoursEntry) {
    if (approveLock.current) return;
    approveLock.current = true;
    setPendingId(entry.id);
    setError(null);
    const result = await approveHours(entry, {
      startTime: entry.startTime,
      endTime: entry.endTime,
    });
    approveLock.current = false;
    setPendingId(null);
    if (!result.ok) setError(result.reason);
  }

  function actions(entry: HoursEntry, shift: Shift) {
    return (
      <div className="flex gap-2">
        {entry.status === "APPROVED" ? null : (
          <Button
            size="sm"
            loading={pendingId === entry.id}
            disabled={pendingId !== null}
            onClick={() => void approve(entry)}
          >
            Approve
          </Button>
        )}
        <Button
          size="sm"
          variant="secondary"
          disabled={pendingId !== null}
          onClick={() => setCorrecting({ entry, shift })}
        >
          Correct
        </Button>
      </div>
    );
  }

  function downloadCsv() {
    const rows = [...approved]
      .sort((a, b) => calendarDayKey(a.shift.date).localeCompare(calendarDayKey(b.shift.date)))
      .map(({ entry, shift }) => ({
        name: getEmployeeName(entry.employeeId),
        email: company?.employees.find((person) => person.id === entry.employeeId)?.email ?? "",
        date: calendarDayKey(shift.date),
        area: shift.area ?? "",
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
        description="Check what people worked against the plan, then approve it for payroll."
      />

      {error ? <Notice tone="error">{error}</Notice> : null}

      {!loading && entries.length > 0 ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted">
            {waiting > 0
              ? `${waiting} waiting for your approval. The download only includes approved hours.`
              : "All approved."}{" "}
            Hours stay here for five weeks.
          </p>
          <Button variant="secondary" disabled={approved.length === 0} onClick={downloadCsv}>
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
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-medium text-foreground">
                      {getEmployeeName(entry.employeeId)}
                    </p>
                    <HoursBadge entry={entry} />
                  </div>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatDayLabel(shift.date)} · {shiftName(shift) ?? "Shift"}
                  </p>
                  <p className="mt-2 text-xs text-muted">
                    Scheduled {scheduled} · Worked {worked}
                  </p>
                  <p className="mt-1 text-xs text-muted">
                    {formatHourCount(hoursBetween(entry.startTime, entry.endTime))}
                  </p>
                  <Correction entry={entry} />
                  {entry.note ? (
                    <p className="mt-2 text-xs text-muted">{entry.note}</p>
                  ) : null}
                  <div className="mt-3">{actions(entry, shift)}</div>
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
                  <TableHead>Worked</TableHead>
                  <TableHead>Hours</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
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
                      <TableCell>
                        {formatDayLabel(shift.date)}
                        {shiftName(shift) ? (
                          <p className="mt-1 text-xs text-muted">{shiftName(shift)}</p>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        {formatTimeRange(shift.startTime, shift.endTime)}
                      </TableCell>
                      <TableCell>
                        {formatTimeRange(entry.startTime, entry.endTime)}
                        <Correction entry={entry} />
                      </TableCell>
                      <TableCell>
                        {formatHourCount(
                          hoursBetween(entry.startTime, entry.endTime),
                        )}
                      </TableCell>
                      <TableCell>
                        <HoursBadge entry={entry} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{actions(entry, shift)}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      {correcting ? (
        <CorrectHours
          entry={correcting.entry}
          shift={correcting.shift}
          onClose={() => setCorrecting(null)}
        />
      ) : null}
    </div>
  );
}

function HoursBadge({ entry }: { entry: HoursEntry }) {
  return entry.status === "APPROVED" ? (
    <Badge variant="success">Approved</Badge>
  ) : (
    <Badge variant="pending">Waiting</Badge>
  );
}

function Correction({ entry }: { entry: HoursEntry }) {
  const before = timesBeforeCorrection(entry);
  if (!before && !entry.reviewNote) return null;
  return (
    <p className="mt-1 text-xs text-muted">
      {before ? `Corrected. They sent ${formatTimeRange(before.startTime, before.endTime)}. ` : null}
      {entry.reviewNote ? `Your note: ${entry.reviewNote}` : null}
    </p>
  );
}
