"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { getEmployeeName } from "@/lib/services";
import { approveHours } from "@/lib/services/schedule";
import { formatDayLabel, formatTimeRange } from "@/lib/utils";
import type { HoursEntry, Shift } from "@/types";

type CorrectHoursProps = {
  entry: HoursEntry;
  shift: Shift;
  onClose: () => void;
};

export function CorrectHours({ entry, shift, onClose }: CorrectHoursProps) {
  const [startTime, setStartTime] = useState(entry.startTime);
  const [endTime, setEndTime] = useState(entry.endTime);
  const [reviewNote, setReviewNote] = useState(entry.reviewNote ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    const result = await approveHours(entry, { startTime, endTime, reviewNote });
    if (result.ok) {
      onClose();
      return;
    }
    setError(result.reason);
    setSaving(false);
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!saving) onClose();
      }}
      title={`Correct hours for ${getEmployeeName(entry.employeeId)}`}
      description={`${formatDayLabel(shift.date)} · Planned ${formatTimeRange(shift.startTime, shift.endTime)}`}
    >
      <form className="flex flex-col gap-4" onSubmit={save}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Started"
            name="startTime"
            type="time"
            required
            value={startTime}
            onChange={(event) => setStartTime(event.target.value)}
          />
          <Input
            label="Finished"
            name="endTime"
            type="time"
            required
            value={endTime}
            onChange={(event) => setEndTime(event.target.value)}
          />
        </div>
        <Input
          label="Reason (optional)"
          name="reviewNote"
          maxLength={200}
          value={reviewNote}
          hint="They can see this, and the times they sent stay on record."
          onChange={(event) => setReviewNote(event.target.value)}
        />
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            Save and approve
          </Button>
        </div>
      </form>
    </Modal>
  );
}
