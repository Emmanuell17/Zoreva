"use client";

import { useRef, useState } from "react";
import { EmployeeHoursForm } from "@/components/employee/employee-hours-form";
import { ScheduleSaveBanner } from "@/components/schedule/schedule-save-banner";
import { PageHeader } from "@/components/layout/page-header";
import { ShiftCard } from "@/components/shifts/shift-card";
import { ShiftCardList } from "@/components/shifts/shift-card-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useBusinessTimeZone } from "@/hooks/use-business-timezone";
import { useCurrentEmployeeId } from "@/hooks/use-current-employee";
import { useInitialLoading } from "@/hooks/use-initial-loading";
import { useSchedule } from "@/hooks/use-schedule";
import { shiftsForEmployee } from "@/lib/rota/week";
import { timesBeforeCorrection } from "@/lib/hours/review";
import { submitHours } from "@/lib/services/schedule";
import {
  formatHourCount,
  hoursBetween,
  hoursForSignup,
  isPastShift,
} from "@/lib/shift-utils";
import { shiftName } from "@/lib/shifts/areas";
import { formatTimeRange } from "@/lib/utils";
import type { HoursEntry, Shift } from "@/types";

export function EmployeeHoursPanel() {
  const loading = useInitialLoading();
  const employeeId = useCurrentEmployeeId();
  const timeZone = useBusinessTimeZone();
  const { shifts, signups, hours } = useSchedule();
  const [target, setTarget] = useState<{ shift: Shift; entry: HoursEntry | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const savingId = useRef<string | null>(null);
  const [savingShiftId, setSavingShiftId] = useState<string | null>(null);

  async function saveScheduled(shift: Shift) {
    if (savingId.current) return;
    savingId.current = shift.id;
    setSavingShiftId(shift.id);
    setError(null);
    const result = await submitHours({
      shiftId: shift.id,
      startTime: shift.startTime,
      endTime: shift.endTime,
    });
    savingId.current = null;
    setSavingShiftId(null);
    if (!result.ok) setError(result.reason);
  }

  const now = new Date();
  const past = shiftsForEmployee(employeeId, shifts, signups)
    .filter(({ shift }) => isPastShift(shift, now, timeZone))
    .map(({ shift }) => ({ shift, hours: hoursForSignup(hours, shift.id, employeeId) ?? null }))
    .reverse();

  const due = past.filter((item) => !item.hours);
  const submitted = past.filter((item) => item.hours);

  return (
    <div>
      <PageHeader
        title="Hours"
        description="Enter the hours you worked after a shift ends. You can change them until your manager approves them."
      />
      <ScheduleSaveBanner />
      {error ? (
        <Notice tone="error">{error}</Notice>
      ) : null}

      <div className="grid gap-8">
        <section>
          <h3 className="mb-3 text-lg font-bold tracking-tight">
            To enter
          </h3>
          <ShiftCardList
            loading={loading}
            empty={due.length === 0}
            emptyTitle="No hours waiting"
            emptyDescription="After a shift ends, it will show up here."
          >
            {due.map(({ shift }) => (
              <ShiftCard
                key={shift.id}
                date={shift.date}
                startTime={shift.startTime}
                endTime={shift.endTime}
                label={shiftName(shift)}
                badges={<Badge variant="warning">Hours due</Badge>}
                meta={`Scheduled ${formatHourCount(hoursBetween(shift.startTime, shift.endTime))}`}
                actions={
                  <>
                    <Button
                      loading={savingShiftId === shift.id}
                      disabled={savingShiftId !== null}
                      onClick={() => void saveScheduled(shift)}
                    >
                      I worked these hours
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={savingShiftId !== null}
                      onClick={() => setTarget({ shift, entry: null })}
                    >
                      Change
                    </Button>
                  </>
                }
              />
            ))}
          </ShiftCardList>
        </section>

        <section>
          <h3 className="mb-3 text-lg font-bold tracking-tight">
            Sent
          </h3>
          <ShiftCardList
            loading={loading}
            empty={submitted.length === 0}
            emptyTitle="No hours sent yet"
            emptyDescription="Hours you enter will show up here."
          >
            {submitted.map(({ shift, hours: entry }) => (
              <ShiftCard
                key={shift.id}
                date={shift.date}
                startTime={shift.startTime}
                endTime={shift.endTime}
                label={shiftName(shift)}
                badges={
                  entry?.status === "APPROVED" ? (
                    <Badge variant="success">Approved</Badge>
                  ) : (
                    <Badge variant="pending">Waiting</Badge>
                  )
                }
                meta={
                  entry ? <SentHours entry={entry} /> : undefined
                }
                actions={
                  entry?.status === "SUBMITTED" ? (
                    <Button variant="ghost" onClick={() => setTarget({ shift, entry })}>
                      Change
                    </Button>
                  ) : undefined
                }
              />
            ))}
          </ShiftCardList>
        </section>
      </div>

      <EmployeeHoursForm
        shift={target?.shift ?? null}
        entry={target?.entry}
        onClose={() => setTarget(null)}
      />
    </div>
  );
}

function SentHours({ entry }: { entry: HoursEntry }) {
  const before = timesBeforeCorrection(entry);
  return (
    <>
      Worked {formatTimeRange(entry.startTime, entry.endTime)} ·{" "}
      {formatHourCount(hoursBetween(entry.startTime, entry.endTime))}
      {before ? (
        <span className="mt-1 block">
          Your manager corrected this. You sent {formatTimeRange(before.startTime, before.endTime)}.
        </span>
      ) : null}
      {entry.reviewNote ? <span className="mt-1 block">Manager: {entry.reviewNote}</span> : null}
    </>
  );
}
