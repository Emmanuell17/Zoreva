"use client";

import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { useBusinessTimeZone } from "@/hooks/use-business-timezone";
import { useSchedule } from "@/hooks/use-schedule";
import { shiftsForEmployee } from "@/lib/rota/week";
import { removeEmployee } from "@/lib/services/schedule";
import { isUpcomingShift } from "@/lib/shift-utils";
import type { User } from "@/types";

export function RemoveEmployee({ person, onClose }: { person: User; onClose: () => void }) {
  const { shifts, signups, hours } = useSchedule();
  const timeZone = useBusinessTimeZone();
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const now = new Date();
  const upcoming = shiftsForEmployee(person.id, shifts, signups).filter(({ shift }) =>
    isUpcomingShift(shift, now, timeZone),
  ).length;
  const sent = hours.filter((entry) => entry.employeeId === person.id).length;

  async function handleRemove() {
    setRemoving(true);
    setError(null);
    const result = await removeEmployee(person.id);
    if (result.ok) {
      onClose();
      return;
    }
    setError(result.reason);
    setRemoving(false);
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!removing) onClose();
      }}
      title={`Remove ${person.name}?`}
      description="This cannot be undone."
    >
      <ul className="list-disc space-y-1.5 pl-5 text-soft">
        {person.leftAt ? null : <li>They lose access straight away.</li>}
        {upcoming > 0 ? (
          <li>
            They come off {upcoming} upcoming {upcoming === 1 ? "shift" : "shifts"}, which{" "}
            {upcoming === 1 ? "opens" : "open"} up again.
          </li>
        ) : null}
        <li>Their availability, time off, shift history and hours are erased.</li>
        {person.leftAt ? null : (
          <li>Your team code changes, so they cannot use it to join again. Share the new one.</li>
        )}
      </ul>
      {sent > 0 ? (
        <p className="mt-4 rounded-md bg-raised p-3 text-sm">
          {person.name} sent hours for {sent} {sent === 1 ? "shift" : "shifts"}.{" "}
          <Link href="/admin/hours" className="font-semibold underline underline-offset-4">
            Download them for payroll first
          </Link>
          .
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-4 text-sm text-danger">
          {error}
        </p>
      ) : null}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" disabled={removing} onClick={onClose}>
          Keep them
        </Button>
        <Button variant="danger" loading={removing} onClick={() => void handleRemove()}>
          Remove
        </Button>
      </div>
    </Modal>
  );
}
