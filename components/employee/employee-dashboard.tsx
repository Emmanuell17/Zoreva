"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { DeleteAccount } from "@/components/auth/delete-account";
import { EmployeeNameCard } from "@/components/employee/employee-name-card";
import { ShiftActionNotice } from "@/components/employee/shift-action-notice";
import { PageHeader } from "@/components/layout/page-header";
import { ShiftTime } from "@/components/shifts/shift-card";
import { Button } from "@/components/ui/button";
import { LoadingState } from "@/components/ui/loading-state";
import { useBusinessTimeZone } from "@/hooks/use-business-timezone";
import { useCompany } from "@/hooks/use-company";
import { useCurrentEmployeeId } from "@/hooks/use-current-employee";
import { useInitialLoading } from "@/hooks/use-initial-loading";
import { useSchedule } from "@/hooks/use-schedule";
import { useShiftCommand } from "@/hooks/use-shift-command";
import { coverageForShift, isPublishedShift, shiftsForEmployee } from "@/lib/rota/week";
import { confirmShift, submitHours } from "@/lib/services/schedule";
import { hoursForSignup, isPastShift, isUpcomingShift } from "@/lib/shift-utils";
import { shiftName, worksInArea } from "@/lib/shifts/areas";
import { formatDayLabel } from "@/lib/utils";
import type { Shift } from "@/types";

const linkButton =
  "inline-flex h-11 items-center justify-center rounded-md px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-night";

export function EmployeeDashboard() {
  const loading = useInitialLoading();
  const company = useCompany();
  const timeZone = useBusinessTimeZone();
  const employeeId = useCurrentEmployeeId();
  const { shifts, signups, hours } = useSchedule();
  const { pending, error, success, canRetry, run, retry } = useShiftCommand();
  const [hoursError, setHoursError] = useState<string | null>(null);
  const hoursLock = useRef(false);
  const [savingHours, setSavingHours] = useState(false);

  const now = new Date();
  const mine = shiftsForEmployee(employeeId, shifts, signups);
  const upcoming = mine.filter(({ shift }) => isUpcomingShift(shift, now, timeZone));
  const hoursDue = mine.filter(
    ({ shift }) =>
      isPastShift(shift, now, timeZone) && !hoursForSignup(hours, shift.id, employeeId),
  );
  const mineIds = new Set(mine.map(({ shift }) => shift.id));
  const me = company?.employees.find((employee) => employee.id === employeeId);
  const openCount = shifts.filter(
    (shift) =>
      isPublishedShift(shift) &&
      isUpcomingShift(shift, now, timeZone) &&
      !mineIds.has(shift.id) &&
      worksInArea(me, shift) &&
      coverageForShift(shift, signups).open > 0,
  ).length;

  // A shift that is about to start matters more than paperwork for one that ended.
  const toConfirm = upcoming.find(({ confirmed }) => !confirmed);
  const hoursNow = toConfirm ? undefined : hoursDue[0];
  const next = toConfirm || hoursNow ? undefined : upcoming[0];

  async function sendScheduledHours(shift: Shift) {
    if (hoursLock.current) return;
    hoursLock.current = true;
    setSavingHours(true);
    setHoursError(null);
    try {
      const result = await submitHours({
        shiftId: shift.id,
        startTime: shift.startTime,
        endTime: shift.endTime,
      });
      if (!result.ok) setHoursError(result.reason);
    } finally {
      hoursLock.current = false;
      setSavingHours(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title={company?.companyName ?? "Home"} />

      <ShiftActionNotice error={error} success={success} onRetry={canRetry ? retry : null} />
      <ShiftActionNotice error={hoursError} success={null} onRetry={null} />

      <div className="grid gap-4">
        {loading ? (
          <LoadingState variant="cards" rows={2} label="Loading your next step" />
        ) : toConfirm ? (
          <NextStep title="Are you coming?" shift={toConfirm.shift}>
            <Button
              size="lg"
              className="w-full sm:w-auto sm:flex-1"
              loading={pending === `confirm:${toConfirm.shift.id}`}
              disabled={pending !== null}
              onClick={() => {
                const shiftId = toConfirm.shift.id;
                void run(`confirm:${shiftId}`, async () => {
                  const result = await confirmShift(shiftId);
                  if (!result.ok) return result;
                  return { ok: true, message: "Confirmed. Your manager can see you are coming." };
                });
              }}
            >
              I&apos;m coming
            </Button>
          </NextStep>
        ) : hoursNow ? (
          <NextStep title="Did you work these hours?" shift={hoursNow.shift}>
            <Button
              size="lg"
              className="w-full sm:w-auto sm:flex-1"
              loading={savingHours}
              onClick={() => void sendScheduledHours(hoursNow.shift)}
            >
              Yes, send them
            </Button>
            <Link
              href="/employee/hours"
              className={`${linkButton} h-12 border sm:flex-1 border-border hover:bg-raised`}
            >
              No, change them
            </Link>
          </NextStep>
        ) : next ? (
          <NextStep
            title="Your next shift is confirmed"
            shift={next.shift}
          />
        ) : (
          <section className="rounded-lg border border-border bg-surface p-5">
            <h3 className="text-xl font-extrabold tracking-tight">No upcoming shifts</h3>
            <p className="mt-1 text-muted">
              {openCount > 0
                ? "There are open shifts you can choose from."
                : "New shifts show up here when your manager publishes them."}
            </p>
          </section>
        )}

        <nav
          aria-label="Shortcuts"
          className="divide-y divide-border rounded-lg border border-border bg-surface"
        >
          <Shortcut
            href="/employee/choose"
            label="Open shifts"
            detail={openCount === 0 ? "None right now" : `${openCount} to choose from`}
          />
          <Shortcut
            href="/employee/schedule"
            label="My shifts"
            detail={upcoming.length === 0 ? "None" : `${upcoming.length} coming up`}
          />
          <Shortcut
            href="/employee/hours"
            label="Hours"
            detail={hoursDue.length === 0 ? "All sent" : `${hoursDue.length} to send`}
          />
        </nav>

        {loading ? null : <EmployeeNameCard />}
        {loading || !company ? null : <DeleteAccount companyName={company.companyName} />}
      </div>
    </div>
  );
}

function NextStep({
  title,
  shift,
  children,
}: {
  title: string;
  shift: Shift;
  children?: React.ReactNode;
}) {
  return (
    <section className="rounded-lg border border-border bg-surface p-5">
      <h3 className="text-xl font-extrabold tracking-tight">{title}</h3>
      <div className="mt-4 flex items-center gap-4">
        <ShiftTime startTime={shift.startTime} endTime={shift.endTime} className="w-24 py-3" />
        <div className="min-w-0">
          <p className="text-lg font-bold">{formatDayLabel(shift.date)}</p>
          {shiftName(shift) ? <p className="text-muted">{shiftName(shift)}</p> : null}
          {shift.note ? <p className="text-sm text-soft">{shift.note}</p> : null}
        </div>
      </div>
      {children ? <div className="mt-5 flex flex-col gap-2 sm:flex-row">{children}</div> : null}
    </section>
  );
}

function Shortcut({ href, label, detail }: { href: string; label: string; detail: string }) {
  return (
    <Link
      href={href}
      className="flex min-h-14 items-center justify-between gap-3 px-5 py-3 transition-colors first:rounded-t-lg last:rounded-b-lg hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-night"
    >
      <span className="font-semibold">{label}</span>
      <span className="text-sm text-muted">{detail}</span>
    </Link>
  );
}
