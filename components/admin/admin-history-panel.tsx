"use client";

import { PageHeader } from "@/components/layout/page-header";
import { ShiftCard } from "@/components/shifts/shift-card";
import { ShiftCardList } from "@/components/shifts/shift-card-list";
import { Badge } from "@/components/ui/badge";
import { useBusinessTimeZone } from "@/hooks/use-business-timezone";
import { useInitialLoading } from "@/hooks/use-initial-loading";
import { useSchedule } from "@/hooks/use-schedule";
import { isPublishedShift, peopleOnShift } from "@/lib/rota/week";
import { getEmployeeName } from "@/lib/services";
import {
  hoursForSignup,
  isPastShift,
  sortShifts,
} from "@/lib/shift-utils";
import { shiftName } from "@/lib/shifts/areas";
import { formatTimeRange } from "@/lib/utils";

export function AdminHistoryPanel() {
  const loading = useInitialLoading();
  const { shifts, signups, hours } = useSchedule();
  const timeZone = useBusinessTimeZone();
  const now = new Date();
  const past = sortShifts(shifts.filter((shift) => isPublishedShift(shift) && isPastShift(shift, now, timeZone))).reverse();

  return (
    <div>
      <PageHeader
        title="History"
        description="Finished shifts from the last five weeks, and the hours people entered."
      />

      <ShiftCardList
        loading={loading}
        empty={past.length === 0}
        emptyTitle="No past shifts yet"
        emptyDescription="A shift moves here when it ends."
      >
        {past.map((shift) => {
          const people = peopleOnShift(shift, signups);

          return (
            <ShiftCard
              key={shift.id}
              date={shift.date}
              startTime={shift.startTime}
              endTime={shift.endTime}
              label={shiftName(shift)}
              badges={
                <Badge variant="default">
                  {people.length} {people.length === 1 ? "person" : "people"}
                </Badge>
              }
              meta={
                people.length === 0 ? (
                  "Nobody was on this shift"
                ) : (
                  <ul className="mt-1 space-y-1">
                    {people.map((employeeId) => {
                      const entry = hoursForSignup(
                        hours,
                        shift.id,
                        employeeId,
                      );

                      return (
                        <li key={employeeId}>
                          {getEmployeeName(employeeId)}
                          {entry
                            ? ` · ${formatTimeRange(entry.startTime, entry.endTime)}`
                            : " · no hours entered"}
                        </li>
                      );
                    })}
                  </ul>
                )
              }
            />
          );
        })}
      </ShiftCardList>
    </div>
  );
}
