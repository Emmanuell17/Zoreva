"use client";

import Link from "next/link";
import { useState } from "react";
import { ShiftActionNotice } from "@/components/employee/shift-action-notice";
import { PageHeader } from "@/components/layout/page-header";
import { ShiftCard } from "@/components/shifts/shift-card";
import { ShiftCardList } from "@/components/shifts/shift-card-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useBusinessTimeZone } from "@/hooks/use-business-timezone";
import { useCurrentEmployeeId } from "@/hooks/use-current-employee";
import { useInitialLoading } from "@/hooks/use-initial-loading";
import { useSchedule } from "@/hooks/use-schedule";
import { useShiftCommand } from "@/hooks/use-shift-command";
import { shiftsForEmployee } from "@/lib/rota/week";
import { confirmShift, leaveShift } from "@/lib/services/schedule";
import { isUpcomingShift } from "@/lib/shift-utils";
import { shiftName } from "@/lib/shifts/areas";
import { formatDayLabel, formatTimeRange } from "@/lib/utils";
import type { Shift } from "@/types";

export function EmployeeSchedulePanel() {
  const loading = useInitialLoading();
  const employeeId = useCurrentEmployeeId();
  const timeZone = useBusinessTimeZone();
  const [leaving, setLeaving] = useState<Shift | null>(null);
  const { shifts, signups } = useSchedule();
  const { pending, error, success, canRetry, run, retry } = useShiftCommand();

  function handleConfirm(shiftId: string) {
    void run(`confirm:${shiftId}`, async () => {
      const result = await confirmShift(shiftId);
      if (!result.ok) return result;
      return { ok: true, message: "You're confirmed for this shift." };
    });
  }

  function handleLeave(shiftId: string) {
    void run(`leave:${shiftId}`, async () => {
      const result = await leaveShift(shiftId);
      if (!result.ok) return result;
      return { ok: true, message: "You left that shift." };
    });
  }

  const now = new Date();
  const scheduled = shiftsForEmployee(employeeId, shifts, signups).filter(({ shift }) =>
    isUpcomingShift(shift, now, timeZone),
  );

  return (
    <div>
      <PageHeader
        title="My shifts"
        description="Confirm each shift so your manager knows you are coming."
      />

      <ShiftActionNotice
        error={error}
        success={success}
        onRetry={canRetry ? retry : null}
      />

      <ShiftCardList
        loading={loading}
        empty={scheduled.length === 0}
        emptyTitle="No upcoming shifts"
        emptyDescription="Shifts you choose, and shifts your manager puts you on, show up here."
        emptyAction={
          <Link
            href="/employee/choose"
            className="inline-flex h-11 items-center rounded-md bg-foreground px-4 text-sm font-semibold text-white hover:bg-night"
          >
            See open shifts
          </Link>
        }
      >
        {scheduled.map(({ shift, signup, confirmed }) => (
          <ShiftCard
            key={shift.id}
            date={shift.date}
            startTime={shift.startTime}
            endTime={shift.endTime}
            label={shiftName(shift)}
            note={shift.note}
            badges={
              <Badge variant={confirmed ? "confirmed" : "pending"}>
                {confirmed ? "Confirmed" : "Not confirmed"}
              </Badge>
            }
            meta={signup ? null : "Planned by your manager. If you can't work it, tell them."}
            actions={
              signup || !confirmed ? (
                <>
                {!confirmed ? (
                  <Button
                    loading={pending === `confirm:${shift.id}`}
                    disabled={pending !== null}
                    onClick={() => handleConfirm(shift.id)}
                  >
                    I&apos;m coming
                  </Button>
                ) : null}
                {signup ? (
                  <Button
                    variant="ghost"
                    loading={pending === `leave:${shift.id}`}
                    disabled={pending !== null}
                    onClick={() => setLeaving(shift)}
                  >
                    Leave shift
                  </Button>
                ) : null}
                </>
              ) : null
            }
          />
        ))}
      </ShiftCardList>

      <Modal
        open={leaving !== null}
        onClose={() => setLeaving(null)}
        title="Leave this shift?"
        description={
          leaving
            ? `${formatDayLabel(leaving.date)}, ${formatTimeRange(leaving.startTime, leaving.endTime)}. Your spot opens up for someone else.`
            : undefined
        }
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setLeaving(null)}>
            Stay on it
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              if (leaving) handleLeave(leaving.id);
              setLeaving(null);
            }}
          >
            Leave shift
          </Button>
        </div>
      </Modal>
    </div>
  );
}
