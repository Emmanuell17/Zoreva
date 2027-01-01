"use client";

import { useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { useCompany } from "@/hooks/use-company";
import { isJoinedMember } from "@/lib/company/membership";
import { coverageForShift, formatShiftDay, hasConfirmed, peopleOnShift } from "@/lib/rota/week";
import { getEmployeeName } from "@/lib/services";
import { assignEmployee, takeOffShift } from "@/lib/services/schedule";
import { knownAreas, personAreaNames, shiftName, worksInArea } from "@/lib/shifts/areas";
import { formatTimeRange } from "@/lib/utils";
import type { Shift, ShiftSignup, User } from "@/types";

type ShiftDetailsProps = {
  shift: Shift;
  signups: ShiftSignup[];
  employees: User[];
  companyId: string;
  finished: boolean;
  onClose: () => void;
  onEdit: () => void;
  onRemove: () => void;
};

type Warning = { employeeId: string; name: string; reasons: string[] };

export function ShiftDetails({
  shift,
  signups,
  employees,
  companyId,
  finished,
  onClose,
  onEdit,
  onRemove,
}: ShiftDetailsProps) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<Warning | null>(null);
  const lock = useRef(false);
  const known = knownAreas(useCompany());

  const coverage = coverageForShift(shift, signups);
  const onShift = peopleOnShift(shift, signups);
  const others = employees
    .filter((employee) => isJoinedMember(employee, companyId) && !onShift.includes(employee.id))
    .sort(
      (a, b) =>
        Number(worksInArea(b, shift)) - Number(worksInArea(a, shift)) || a.name.localeCompare(b.name),
    );
  const isDraft = shift.status === "draft";

  async function run(employeeId: string, work: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(employeeId);
    setError(null);
    setWarning(null);
    try {
      await work();
    } catch {
      setError("Could not save this. Check your connection and try again.");
    } finally {
      lock.current = false;
      setBusy(null);
    }
  }

  function assign(employeeId: string, name: string, acknowledgeWarnings = false) {
    void run(employeeId, async () => {
      const result = await assignEmployee(shift.id, employeeId, { acknowledgeWarnings });
      if (result.ok) return;
      if (result.level === "warn") setWarning({ employeeId, name, reasons: result.warnings });
      else setError(result.reason);
    });
  }

  function remove(employeeId: string) {
    void run(employeeId, async () => {
      const result = await takeOffShift(shift.id, employeeId);
      if (!result.ok) setError(result.reason);
    });
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!lock.current) onClose();
      }}
      title={`${formatShiftDay(shift.date)}, ${formatTimeRange(shift.startTime, shift.endTime)}`}
      description={[shiftName(shift), `${coverage.filled} of ${coverage.headcount} people`, isDraft ? "Draft" : null]
        .filter(Boolean)
        .join(" · ")}
    >
      <div className="grid gap-5">
        {shift.note ? <p className="text-soft">{shift.note}</p> : null}

        {onShift.length > 0 ? (
          <section>
            <h3 className="mb-1 text-sm font-medium text-muted">On this shift</h3>
            <ul className="divide-y divide-border">
              {onShift.map((employeeId) => {
                const confirmed = hasConfirmed(shift, employeeId, signups);
                return (
                  <li key={employeeId} className="flex min-h-12 items-center gap-3">
                    <span className="min-w-0 flex-1 truncate font-medium">
                      {getEmployeeName(employeeId)}
                    </span>
                    {isDraft ? null : (
                      <Badge variant={confirmed ? "success" : "pending"}>
                        {confirmed ? "Confirmed" : "Not confirmed yet"}
                      </Badge>
                    )}
                    {finished ? null : (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={busy === employeeId}
                        disabled={busy !== null}
                        onClick={() => remove(employeeId)}
                      >
                        Take off
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {finished ? null : (
          <section>
            <h3 className="mb-1 text-sm font-medium text-muted">Add someone</h3>
            {coverage.open === 0 ? (
              <p className="text-soft">This shift has everyone it needs.</p>
            ) : others.length === 0 ? (
              <p className="text-soft">
                {employees.some((employee) => isJoinedMember(employee, companyId))
                  ? "Everyone is already on this shift."
                  : "Nobody has joined your team yet. Share the invite link first."}
              </p>
            ) : (
              <ul className="max-h-64 divide-y divide-border overflow-y-auto">
                {others.map((employee) => (
                  <li key={employee.id} className="flex min-h-12 items-center justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate font-medium">{employee.name}</span>
                      {worksInArea(employee, shift) ? null : (
                        <span className="block truncate text-sm text-muted">
                          Works in {personAreaNames(employee, known)}
                        </span>
                      )}
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={busy === employee.id}
                      disabled={busy !== null}
                      onClick={() => assign(employee.id, employee.name)}
                    >
                      Add
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}

        {warning ? (
          <Notice tone="warning" className="mb-0">
            <p className="font-semibold">Check before you add {warning.name}</p>
            <ul className="mt-1 list-disc pl-4">
              {warning.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
            <div className="mt-3 flex gap-2">
              <Button size="sm" onClick={() => assign(warning.employeeId, warning.name, true)}>
                Add anyway
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setWarning(null)}>
                Don&apos;t add
              </Button>
            </div>
          </Notice>
        ) : null}
        {error ? <Notice tone="error" className="mb-0">{error}</Notice> : null}

        {finished && !isDraft ? null : (
          <div className="flex justify-between gap-2 border-t border-border pt-4">
            <Button variant="ghost" disabled={busy !== null} onClick={onRemove}>
              Remove shift
            </Button>
            {finished ? null : (
              <Button variant="secondary" disabled={busy !== null} onClick={onEdit}>
                Edit shift
              </Button>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
