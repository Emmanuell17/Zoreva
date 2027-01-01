"use client";

import { useRef, useState } from "react";
import { AreaInput } from "@/components/shifts/area-input";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { getActiveCompany } from "@/lib/company/store";
import { formatDay } from "@/lib/format-day";
import { formatWeekRange, weekDayKeys, weekStartKey } from "@/lib/rota/week";
import type { CreateShiftInput } from "@/lib/services/schedule";
import { getScheduleSnapshot } from "@/lib/services/schedule";
import { getShiftPresets } from "@/lib/shift-presets";
import { shiftTone, toneBlock } from "@/lib/shift-tone";
import { calendarDayKey, isSameShiftSlot, signupsForShift } from "@/lib/shift-utils";
import { knownAreas, shiftName } from "@/lib/shifts/areas";
import { defaultSelectedDays, shiftsToCreate } from "@/lib/shifts/create-defaults";
import { cn, formatTimeRange } from "@/lib/utils";
import {
  validateFutureDate,
  validateOptionalNote,
  validateSlots,
  validateTimeRange,
} from "@/lib/validation";
import type { Shift } from "@/types";

type SaveResult = { ok: true } | { ok: false; reason: string };

type CreateShiftFormProps = {
  onClose: () => void;
  onCreate: (input: CreateShiftInput[]) => Promise<SaveResult>;
  onUpdate: (shiftId: string, input: CreateShiftInput) => Promise<SaveResult>;
  shift?: Shift | null;
  /** The day the manager started from. Its week supplies the other days. */
  initialDate: string;
};

type ShiftDraft = {
  startTime: string;
  endTime: string;
  slots: string;
  label: string;
  area: string;
  note: string;
};

function draftError(draft: ShiftDraft): string | undefined {
  const range = validateTimeRange(draft.startTime, draft.endTime);
  return (
    range.startTime ||
    range.endTime ||
    validateSlots(draft.slots) ||
    validateOptionalNote(draft.note)
  );
}

function draftToInput(date: string, draft: ShiftDraft): CreateShiftInput {
  return {
    date,
    startTime: draft.startTime,
    endTime: draft.endTime,
    slots: Number(draft.slots),
    label: draft.label.trim() || null,
    area: draft.area.trim() || null,
    note: draft.note.trim() || null,
    positions: [],
  };
}

/** Mount this only while it is open, so every opening starts fresh. */
export function CreateShiftForm(props: CreateShiftFormProps) {
  return props.shift ? <EditForm {...props} shift={props.shift} /> : <CreateForm {...props} />;
}

function useSubmit(onClose: () => void) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lock = useRef(false);

  async function submit(work: () => Promise<SaveResult>) {
    if (lock.current) return;
    lock.current = true;
    setSaving(true);
    setError(null);
    let done = false;
    try {
      const result = await work();
      if (result.ok) done = true;
      else setError(result.reason);
    } catch {
      setError("Could not save the shift. Check your connection and try again.");
    } finally {
      lock.current = false;
      setSaving(false);
    }
    if (done) onClose();
  }

  function close() {
    if (!lock.current) onClose();
  }

  return { saving, error, setError, submit, close };
}

function CreateForm({ onClose, onCreate, initialDate }: CreateShiftFormProps) {
  const today = calendarDayKey(new Date());
  const week = weekStartKey(initialDate);
  const days = weekDayKeys(week);
  const openDays = days.filter((day) => day >= today);
  const presets = getShiftPresets();
  const [selectedDays, setSelectedDays] = useState(() => defaultSelectedDays(openDays, initialDate));
  const [selectedPresets, setSelectedPresets] = useState<number[]>([0]);
  const [presetSlots, setPresetSlots] = useState(() => presets.map((preset) => String(preset.slots)));
  const [custom, setCustom] = useState<ShiftDraft | null>(null);
  const { saving, error, setError, submit, close } = useSubmit(onClose);

  const count = shiftsToCreate({
    severalDays: true,
    selectedDayCount: selectedDays.length,
    presetCount: selectedPresets.length + (custom ? 1 : 0),
  });

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const drafts: ShiftDraft[] = presets.flatMap((preset, index) =>
      selectedPresets.includes(index)
        ? [
            {
              startTime: preset.startTime,
              endTime: preset.endTime,
              slots: presetSlots[index] ?? "",
              label: preset.label,
              area: preset.area,
              note: "",
            },
          ]
        : [],
    );
    if (custom) drafts.push(custom);

    const invalid = drafts.map(draftError).find(Boolean);
    if (invalid) {
      setError(invalid);
      return;
    }

    void submit(async () => {
      const inputs = selectedDays.flatMap((date) => drafts.map((draft) => draftToInput(date, draft)));
      const existing = getScheduleSnapshot().shifts;
      const fresh = inputs.filter(
        (input) => !existing.some((shift) => isSameShiftSlot(shift, input)),
      );
      if (fresh.length === 0) {
        return { ok: false, reason: "Those shifts are already in this week." };
      }
      return onCreate(fresh);
    });
  }

  return (
    <Modal open onClose={close} title="Add shifts" description={`Week of ${formatWeekRange(week)}`}>
      <form onSubmit={handleSubmit} noValidate className="grid gap-5">
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-soft">Days</legend>
          <div className="grid grid-cols-7 gap-1.5">
            {days.map((day) => {
              const selected = selectedDays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={selected}
                  aria-label={formatDay(day, { weekday: "long", day: "numeric", month: "long" })}
                  disabled={day < today}
                  onClick={() =>
                    setSelectedDays((current) =>
                      selected ? current.filter((item) => item !== day) : [...current, day],
                    )
                  }
                  className={cn(
                    "flex min-h-14 flex-col items-center justify-center rounded-md border text-sm transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-night disabled:opacity-35",
                    selected
                      ? "border-foreground bg-foreground text-white"
                      : "border-border text-soft hover:border-muted",
                  )}
                >
                  <span>{formatDay(day, { weekday: "short" }).slice(0, 2)}</span>
                  <span className="font-bold">{formatDay(day, { day: "numeric" })}</span>
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-soft">Shifts</legend>
          <div className="grid gap-2">
            {presets.map((preset, index) => {
              const selected = selectedPresets.includes(index);
              return (
                <div
                  key={`${preset.label}-${index}`}
                  className={cn(
                    "flex items-center gap-3 rounded-md border p-2",
                    selected ? "border-foreground" : "border-border",
                  )}
                >
                  <label className="flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() =>
                        setSelectedPresets((current) =>
                          selected ? current.filter((item) => item !== index) : [...current, index],
                        )
                      }
                      className="ml-1 h-5 w-5 shrink-0 accent-foreground"
                    />
                    <span
                      className={cn(
                        "shrink-0 rounded px-2 py-1 text-sm font-semibold",
                        toneBlock[shiftTone(preset.startTime)],
                      )}
                    >
                      {formatTimeRange(preset.startTime, preset.endTime)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate leading-tight font-medium">
                        {preset.area || preset.label}
                      </span>
                      {preset.area ? (
                        <span className="block truncate text-sm leading-tight text-muted">
                          {preset.label}
                        </span>
                      ) : null}
                    </span>
                  </label>
                  {selected ? (
                    <PeopleCount
                      label={`People on ${shiftName(preset)}`}
                      value={presetSlots[index] ?? ""}
                      onChange={(value) =>
                        setPresetSlots((current) =>
                          current.map((item, position) => (position === index ? value : item)),
                        )
                      }
                    />
                  ) : null}
                </div>
              );
            })}

            {custom ? (
              <div className="grid gap-3 rounded-md border border-foreground p-3">
                <DraftFields draft={custom} onChange={setCustom} />
                <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => setCustom(null)}>
                  Remove this shift
                </Button>
              </div>
            ) : (
              <Button
                variant="ghost"
                className="justify-self-start"
                onClick={() =>
                  setCustom({ startTime: "", endTime: "", slots: "1", label: "", area: "", note: "" })
                }
              >
                Add another time
              </Button>
            )}
          </div>
        </fieldset>

        {error ? <Notice tone="error" className="mb-0">{error}</Notice> : null}

        <Button type="submit" size="lg" loading={saving} disabled={count === 0}>
          {count === 0
            ? "Choose a day and a shift"
            : `Add ${count} ${count === 1 ? "shift" : "shifts"} as draft`}
        </Button>
      </form>
    </Modal>
  );
}

function EditForm({ onClose, onUpdate, shift }: CreateShiftFormProps & { shift: Shift }) {
  const [date, setDate] = useState(calendarDayKey(shift.date));
  const [draft, setDraft] = useState<ShiftDraft>({
    startTime: shift.startTime,
    endTime: shift.endTime,
    slots: String(shift.slots),
    label: shift.label ?? "",
    area: shift.area ?? "",
    note: shift.note ?? "",
  });
  const { saving, error, setError, submit, close } = useSubmit(onClose);

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const invalid = validateFutureDate(date) || draftError(draft);
    if (invalid) {
      setError(invalid);
      return;
    }
    void submit(async () => {
      const { shifts, signups } = getScheduleSnapshot();
      const input = { ...draftToInput(date, draft), positions: [...(shift.positions ?? [])] };
      const taken = signupsForShift(signups, shift.id).length;
      if (input.slots < taken) {
        return {
          ok: false,
          reason: `${taken} ${taken === 1 ? "person has" : "people have"} already chosen this shift. Keep at least ${taken} spots.`,
        };
      }
      if (shifts.some((item) => item.id !== shift.id && isSameShiftSlot(item, input))) {
        return { ok: false, reason: "That area already has a shift on this day at these times." };
      }
      return onUpdate(shift.id, input);
    });
  }

  return (
    <Modal open onClose={close} title="Edit shift">
      <form onSubmit={handleSubmit} noValidate className="grid gap-4">
        <Input
          label="Date"
          name="date"
          type="date"
          value={date}
          onChange={(event) => setDate(event.target.value)}
        />
        <DraftFields draft={draft} onChange={setDraft} />
        {error ? <Notice tone="error" className="mb-0">{error}</Notice> : null}
        <Button type="submit" size="lg" loading={saving}>
          Save shift
        </Button>
      </form>
    </Modal>
  );
}

function DraftFields({
  draft,
  onChange,
}: {
  draft: ShiftDraft;
  onChange: (draft: ShiftDraft) => void;
}) {
  const overnight = Boolean(draft.endTime) && draft.endTime < draft.startTime;
  return (
    <>
      <div className="grid grid-cols-2 gap-3">
        <Input
          label="Start"
          name="startTime"
          type="time"
          value={draft.startTime}
          onChange={(event) => onChange({ ...draft, startTime: event.target.value })}
        />
        <Input
          label="End"
          name="endTime"
          type="time"
          value={draft.endTime}
          hint={overnight ? "Ends the next morning" : undefined}
          onChange={(event) => onChange({ ...draft, endTime: event.target.value })}
        />
      </div>
      <div className="grid grid-cols-[6rem_1fr] gap-3">
        <Input
          label="People"
          name="slots"
          type="number"
          min={1}
          max={50}
          value={draft.slots}
          onChange={(event) => onChange({ ...draft, slots: event.target.value })}
        />
        <Input
          label="Name (optional)"
          name="label"
          maxLength={40}
          value={draft.label}
          onChange={(event) => onChange({ ...draft, label: event.target.value })}
        />
      </div>
      <AreaInput
        name="area"
        value={draft.area}
        suggestions={knownAreas(getActiveCompany())}
        onChange={(area) => onChange({ ...draft, area })}
      />
      <Input
        label="Note for the team (optional)"
        name="note"
        value={draft.note}
        onChange={(event) => onChange({ ...draft, note: event.target.value })}
      />
    </>
  );
}

function PeopleCount({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex shrink-0 items-center gap-2 text-sm text-muted">
      <span aria-hidden className="max-sm:hidden">People</span>
      <input
        type="number"
        min={1}
        max={50}
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 w-16 rounded-md border border-border bg-surface px-2 text-center font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-night"
      />
    </label>
  );
}
