"use client";

import { PageHeader } from "@/components/layout/page-header";
import { ShiftActionNotice } from "@/components/employee/shift-action-notice";
import { ShiftCard, SpotsBadge } from "@/components/shifts/shift-card";
import { ShiftCardList } from "@/components/shifts/shift-card-list";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useBusinessTimeZone } from "@/hooks/use-business-timezone";
import { useCompany } from "@/hooks/use-company";
import { useCurrentEmployeeId } from "@/hooks/use-current-employee";
import { useInitialLoading } from "@/hooks/use-initial-loading";
import { useSchedule } from "@/hooks/use-schedule";
import { assignmentConflicts } from "@/lib/availability/conflicts";
import { useShiftCommand } from "@/hooks/use-shift-command";
import { groupByDay } from "@/lib/group-by-day";
import { coverageForShift, hasConfirmed, isPublishedShift, peopleOnShift } from "@/lib/rota/week";
import { confirmShift, selectShift } from "@/lib/services/schedule";
import { knownAreas, personAreaNames, shiftName, worksInArea } from "@/lib/shifts/areas";
import { employeeHasOverlap, isUpcomingShift } from "@/lib/shift-utils";

export function EmployeeChoosePanel() {
  const loading = useInitialLoading();
  const employeeId = useCurrentEmployeeId();
  const company = useCompany();
  const timeZone = useBusinessTimeZone();
  const now = new Date();
  const { shifts, signups } = useSchedule();
  const { pending, error, success, canRetry, run, retry } = useShiftCommand();

  const me = company?.employees.find((employee) => employee.id === employeeId);
  const myAreas = personAreaNames(me, knownAreas(company));

  const openShifts = shifts.filter(
    (shift) =>
      isPublishedShift(shift) &&
      isUpcomingShift(shift, now, timeZone) &&
      (worksInArea(me, shift) || peopleOnShift(shift, signups).includes(employeeId)),
  );
  const grouped = groupByDay(openShifts);

  function handleChoose(shiftId: string) {
    void run(`book:${shiftId}`, async () => {
      const result = await selectShift(shiftId);
      if (!result.ok) return result;
      return {
        ok: true,
        message: result.alreadyBooked
          ? "You're already on this shift."
          : "Your shift is saved.",
      };
    });
  }

  function handleConfirm(shiftId: string) {
    void run(`confirm:${shiftId}`, async () => {
      const result = await confirmShift(shiftId);
      if (!result.ok) return result;
      return { ok: true, message: "You're confirmed for this shift." };
    });
  }

  return (
    <div>
      <PageHeader
        title="Open shifts"
        description={
          myAreas
            ? `You can pick shifts in ${myAreas}. Ask your manager if you work somewhere else too.`
            : "Choose a shift you can work, then confirm you are coming."
        }
      />

      <ShiftActionNotice
        error={error}
        success={success}
        onRetry={canRetry ? retry : null}
      />

      <ShiftCardList
        loading={loading}
        empty={openShifts.length === 0}
        emptyTitle="No open shifts right now"
        emptyDescription="When your manager publishes a shift, it will show up here."
      >
        {grouped.map((group) => (
          <div key={group.label} className="grid gap-2">
            {group.items.map((shift) => {
              const remaining = coverageForShift(shift, signups).open;
              const planned = (shift.assigneeIds ?? []).includes(employeeId);
              const conflicts = assignmentConflicts({
                employeeId,
                shift,
                shifts,
                signups,
                availability: company?.availability,
                timeOff: company?.timeOff,
                rules: company?.availabilityRules,
              });
              const blocked = conflicts.blockers.find((item) => item.code !== "overlap");
              const caution = conflicts.warnings[0];
              const asYou = (reason: string) =>
                reason
                  .replace("This person has", "You have")
                  .replace("This person asked", "You asked")
                  .replace("This person said", "You said")
                  .replace("This person did not", "You did not");
              const mine = signups.find(
                (signup) =>
                  signup.shiftId === shift.id &&
                  signup.employeeId === employeeId,
              );
              const overlap = employeeHasOverlap(
                employeeId,
                shift,
                shifts,
                signups,
              );

              return (
                <ShiftCard
                  key={shift.id}
                  date={shift.date}
                  startTime={shift.startTime}
                  endTime={shift.endTime}
                  label={shiftName(shift)}
                  note={shift.note}
                  badges={
                    mine || planned ? (
                      <Badge
                        variant={
                          hasConfirmed(shift, employeeId, signups) ? "confirmed" : "pending"
                        }
                      >
                        {hasConfirmed(shift, employeeId, signups) ? "You're coming" : "Not confirmed yet"}
                      </Badge>
                    ) : (
                      <SpotsBadge remaining={remaining} slots={shift.slots} />
                    )
                  }
                  actions={
                    mine || planned ? (
                      !hasConfirmed(shift, employeeId, signups) ? (
                        <Button
                          className="max-sm:w-full"
                          loading={pending === `confirm:${shift.id}`}
                          disabled={pending !== null}
                          onClick={() => handleConfirm(shift.id)}
                        >
                          I&apos;m coming
                        </Button>
                      ) : null
                    ) : blocked ? (
                      <p className="text-sm text-warn">{asYou(blocked.reason)}</p>
                    ) : remaining <= 0 ? (
                      <Button size="sm" variant="secondary" disabled>
                        Full
                      </Button>
                    ) : overlap ? (
                      <Button size="sm" variant="secondary" disabled>
                        Overlaps another shift
                      </Button>
                    ) : (
                      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto sm:max-w-md sm:justify-end">
                        {caution ? (
                          <p className="text-sm text-warn">{asYou(caution.reason)}</p>
                        ) : null}
                        <Button
                          className="max-sm:w-full"
                          loading={pending === `book:${shift.id}`}
                          disabled={pending !== null}
                          onClick={() => handleChoose(shift.id)}
                        >
                          Choose this shift
                        </Button>
                      </div>
                    )
                  }
                />
              );
            })}
          </div>
        ))}
      </ShiftCardList>
    </div>
  );
}
