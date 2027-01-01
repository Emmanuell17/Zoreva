"use client";

import { useRef, useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LoadingState } from "@/components/ui/loading-state";
import { Notice } from "@/components/ui/notice";
import { useCompany } from "@/hooks/use-company";
import { useInitialLoading } from "@/hooks/use-initial-loading";
import { getEmployeeName } from "@/lib/services";
import { reviewTimeOff } from "@/lib/services/availability";
import { formatShiftDay } from "@/lib/rota/week";
import { calendarDayKey } from "@/lib/shift-utils";
import { cn, formatTimeRange } from "@/lib/utils";
import type { AvailabilityWindow } from "@/types";

const WEEK = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
  { value: 0, label: "Sun" },
];

export function AdminAvailabilityPanel() {
  const loading = useInitialLoading();
  const company = useCompany();
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const reviewLock = useRef(false);
  const requests = [...(company?.timeOff ?? [])].sort((a, b) => {
    if (a.status === b.status) return b.createdAt.localeCompare(a.createdAt);
    if (a.status === "pending") return -1;
    if (b.status === "pending") return 1;
    return b.createdAt.localeCompare(a.createdAt);
  });
  const windows = [...(company?.availability ?? [])].sort((a, b) =>
    a.startTime.localeCompare(b.startTime),
  );
  const weekly = [
    ...new Set(
      windows.filter((window) => window.kind === "recurring").map((window) => window.employeeId),
    ),
  ];
  const today = calendarDayKey(new Date());
  const dated = windows
    .filter((window) => window.kind === "date" && (window.date ?? "") >= today)
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));

  async function decide(id: string, status: "approved" | "rejected") {
    if (reviewLock.current) return;
    reviewLock.current = true;
    setPendingId(id);
    setError(null);
    setNotice(null);
    const result = await reviewTimeOff(id, status);
    reviewLock.current = false;
    setPendingId(null);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    setNotice(status === "approved" ? "Time off approved." : "Time off rejected.");
  }

  return (
    <div>
      <PageHeader
        title="Availability"
        description="Answer time-off requests and see when people can work."
      />
      {notice ? (
        <Notice tone="success">{notice}</Notice>
      ) : null}
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : null}
      {loading ? (
        <LoadingState variant="cards" rows={2} label="Loading time off" />
      ) : (
        <div className="grid gap-8">
          <section className="grid gap-2">
            <h3 className="mb-1 text-lg font-bold tracking-tight">Time off</h3>
            {requests.length === 0 ? (
              <div className="rounded-md border border-border bg-surface px-4 py-6">
                <p className="text-sm font-medium text-foreground">No time-off requests</p>
                <p className="mt-1 text-sm text-muted">When someone asks for time off, it shows up here.</p>
              </div>
            ) : (
              requests.map((request) => (
                <article key={request.id} className="rounded-md border border-border bg-surface px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium text-foreground">{getEmployeeName(request.employeeId)}</p>
                      <p className="mt-1 text-sm text-soft">
                        {formatShiftDay(request.startDate)}
                        {request.endDate !== request.startDate ? ` – ${formatShiftDay(request.endDate)}` : ""}
                        {request.startTime && request.endTime
                          ? ` · ${formatTimeRange(request.startTime, request.endTime)}`
                          : " · All day"}
                      </p>
                      {request.reason ? <p className="mt-1 text-xs text-muted">{request.reason}</p> : null}
                    </div>
                    <Badge
                      variant={
                        request.status === "approved"
                          ? "success"
                          : request.status === "rejected"
                            ? "cancelled"
                            : "pending"
                      }
                    >
                      {request.status === "approved" ? "Approved" : request.status === "rejected" ? "Rejected" : "Waiting"}
                    </Badge>
                  </div>
                  {request.status === "pending" ? (
                    <div className="mt-3 flex gap-2">
                      <Button
                        size="sm"
                        loading={pendingId === request.id}
                        disabled={pendingId !== null}
                        onClick={() => void decide(request.id, "approved")}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={pendingId !== null}
                        onClick={() => void decide(request.id, "rejected")}
                      >
                        Reject
                      </Button>
                    </div>
                  ) : null}
                </article>
              ))
            )}
          </section>
          <section className="grid gap-2">
            <h3 className="mb-1 text-lg font-bold tracking-tight">Usual week</h3>
            {weekly.length === 0 ? (
              <p className="text-muted">Nobody has added the hours they can work yet.</p>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-border bg-surface">
                <table className="w-full min-w-[56rem] table-fixed text-left text-sm">
                  <thead>
                    <tr className="border-b border-border text-muted">
                      <th className="sticky left-0 bg-surface px-4 py-3 font-medium">Name</th>
                      {WEEK.map((day) => (
                        <th key={day.value} className="px-2 py-3 font-medium">
                          {day.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {weekly.map((employeeId) => (
                      <tr key={employeeId}>
                        <th className="sticky left-0 bg-surface px-4 py-3 font-medium">
                          {getEmployeeName(employeeId)}
                        </th>
                        {WEEK.map((day) => (
                          <td key={day.value} className="px-2 py-2 align-top">
                            <div className="grid gap-1">
                              {windows
                                .filter(
                                  (window) =>
                                    window.employeeId === employeeId &&
                                    window.kind === "recurring" &&
                                    window.weekday === day.value,
                                )
                                .map((window) => (
                                  <WindowTag key={window.id} window={window} />
                                ))}
                            </div>
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          {dated.length > 0 ? (
            <section className="grid gap-2">
              <h3 className="mb-1 text-lg font-bold tracking-tight">Single dates</h3>
              <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
                {dated.map((window) => (
                  <li key={window.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                    <span className="w-24 text-muted">{formatShiftDay(window.date ?? "")}</span>
                    <span className="min-w-0 flex-1 font-medium">{getEmployeeName(window.employeeId)}</span>
                    <WindowTag window={window} />
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}

function WindowTag({ window }: { window: AvailabilityWindow }) {
  return (
    <span
      className={cn(
        "inline-block w-fit rounded border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap",
        window.available ? "border-ok/25 bg-ok-soft text-ok" : "border-warn/30 bg-warn-soft text-warn",
      )}
    >
      {window.available ? "" : "Not "}
      {formatTimeRange(window.startTime, window.endTime)}
    </span>
  );
}
