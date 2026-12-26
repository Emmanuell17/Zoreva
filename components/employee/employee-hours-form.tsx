"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { editSentHours, submitHours } from "@/lib/services/schedule";
import { formatDayLabel, formatTimeRange } from "@/lib/utils";
import {
  hasFieldErrors,
  validateOptionalNote,
  validateTimeRange,
  type FieldErrors,
} from "@/lib/validation";
import type { HoursEntry, Shift } from "@/types";

type HoursFormProps = {
  shift: Shift | null;
  /** Set when the person fixes hours they already sent. */
  entry?: HoursEntry | null;
  onClose: () => void;
};

export function EmployeeHoursForm({ shift, entry = null, onClose }: HoursFormProps) {
  if (!shift) return null;
  return <HoursFormInner key={shift.id} shift={shift} entry={entry} onClose={onClose} />;
}

function HoursFormInner({
  shift,
  entry,
  onClose,
}: {
  shift: Shift;
  entry: HoursEntry | null;
  onClose: () => void;
}) {
  const [startTime, setStartTime] = useState(entry?.startTime ?? shift.startTime);
  const [endTime, setEndTime] = useState(entry?.endTime ?? shift.endTime);
  const [note, setNote] = useState(entry?.note ?? "");
  const [custom, setCustom] = useState(entry !== null);
  const [errors, setErrors] = useState<FieldErrors<"startTime" | "endTime" | "note">>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submitLock = useRef(false);

  function requestClose() {
    if (submitLock.current) return;
    onClose();
  }

  async function save(nextStart: string, nextEnd: string) {
    if (submitLock.current) return;
    const timeErrors = validateTimeRange(nextStart, nextEnd);
    const nextErrors = {
      ...timeErrors,
      note: validateOptionalNote(note),
    };
    setErrors(nextErrors);
    if (hasFieldErrors(nextErrors)) return;

    submitLock.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const times = { startTime: nextStart, endTime: nextEnd, note };
      const result = entry
        ? await editSentHours(entry, times)
        : await submitHours({ shiftId: shift.id, ...times });
      if (!result.ok) {
        setError(result.reason);
        return;
      }
      onClose();
    } finally {
      submitLock.current = false;
      setSubmitting(false);
    }
  }

  return (
    <Modal
      open
      onClose={requestClose}
      title={entry ? "Change your hours" : "Enter hours"}
      description={`${formatDayLabel(shift.date)} · ${formatTimeRange(shift.startTime, shift.endTime)}`}
    >
      <div className="flex flex-col gap-4">
        {custom ? (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Input
                label="Started"
                name="startTime"
                type="time"
                value={startTime}
                error={errors.startTime}
                onChange={(event) => setStartTime(event.target.value)}
              />
              <Input
                label="Finished"
                name="endTime"
                type="time"
                value={endTime}
                error={errors.endTime}
                onChange={(event) => setEndTime(event.target.value)}
              />
            </div>
            <Input
              label="Note (optional)"
              name="note"
              value={note}
              error={errors.note}
              onChange={(event) => setNote(event.target.value)}
              placeholder="Only if something was different"
            />
          </>
        ) : null}

        {error ? <p className="text-xs text-danger">{error}</p> : null}

        <div className="flex flex-col gap-2">
          <Button
            loading={submitting}
            onClick={() =>
              save(
                custom ? startTime : shift.startTime,
                custom ? endTime : shift.endTime,
              )
            }
          >
            {custom
              ? "Save hours"
              : `Submit ${formatTimeRange(shift.startTime, shift.endTime)}`}
          </Button>
          {entry ? null : custom ? (
            <Button
              variant="ghost"
              disabled={submitting}
              onClick={() => {
                setCustom(false);
                setStartTime(shift.startTime);
                setEndTime(shift.endTime);
              }}
            >
              Use scheduled times
            </Button>
          ) : (
            <Button
              variant="ghost"
              disabled={submitting}
              onClick={() => {
                setStartTime(shift.startTime);
                setEndTime(shift.endTime);
                setCustom(true);
              }}
            >
              Different hours
            </Button>
          )}
        </div>
      </div>
    </Modal>
  );
}
