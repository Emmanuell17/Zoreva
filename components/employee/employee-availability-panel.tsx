"use client";

import { useRef, useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { LoadingState } from "@/components/ui/loading-state";
import { Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { Segmented } from "@/components/ui/segmented";
import { useCompany } from "@/hooks/use-company";
import { useCurrentEmployeeId } from "@/hooks/use-current-employee";
import { useInitialLoading } from "@/hooks/use-initial-loading";
import {
  cancelTimeOff,
  removeAvailabilityWindow,
  requestTimeOff,
  saveAvailabilityWindow,
} from "@/lib/services/availability";
import { formatShiftDay } from "@/lib/rota/week";
import { cn, formatTimeRange } from "@/lib/utils";
import type { AvailabilityWindow } from "@/types";

const WEEKDAYS = [
  { value: 1, label: "Monday" },
  { value: 2, label: "Tuesday" },
  { value: 3, label: "Wednesday" },
  { value: 4, label: "Thursday" },
  { value: 5, label: "Friday" },
  { value: 6, label: "Saturday" },
  { value: 0, label: "Sunday" },
];

type HoursForm = {
  kind: "recurring" | "date";
  weekdays: number[];
  date: string;
  startTime: string;
  endTime: string;
  available: "yes" | "no";
};

type TimeOffForm = {
  startDate: string;
  endDate: string;
  partOfDay: boolean;
  startTime: string;
  endTime: string;
  reason: string;
};

type PendingRemoval = { type: "hours" | "timeOff"; id: string; label: string };

const emptyTimeOff: TimeOffForm = {
  startDate: "",
  endDate: "",
  partOfDay: false,
  startTime: "",
  endTime: "",
  reason: "",
};

export function EmployeeAvailabilityPanel() {
  const loading = useInitialLoading();
  const company = useCompany();
  const employeeId = useCurrentEmployeeId();
  const [hoursForm, setHoursForm] = useState<HoursForm | null>(null);
  const [timeOffForm, setTimeOffForm] = useState<TimeOffForm | null>(null);
  const [pendingRemove, setPendingRemove] = useState<PendingRemoval | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const saveLock = useRef(false);

  const windows = (company?.availability ?? []).filter((item) => item.employeeId === employeeId);
  const requests = (company?.timeOff ?? [])
    .filter((item) => item.employeeId === employeeId)
    .sort((a, b) => b.startDate.localeCompare(a.startDate));
  const dated = windows
    .filter((item) => item.kind === "date")
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));

  function openHours(form: Partial<HoursForm>) {
    setError(null);
    setNotice(null);
    setHoursForm({
      kind: "recurring",
      weekdays: [],
      date: "",
      startTime: "09:00",
      endTime: "17:00",
      available: "yes",
      ...form,
    });
  }

  async function save(work: () => Promise<{ ok: true } | { ok: false; reason: string }>) {
    if (saveLock.current) return false;
    saveLock.current = true;
    setSaving(true);
    setError(null);
    try {
      const result = await work();
      if (!result.ok) setError(result.reason);
      return result.ok;
    } finally {
      saveLock.current = false;
      setSaving(false);
    }
  }

  async function submitHours(event: React.FormEvent) {
    event.preventDefault();
    if (!hoursForm) return;
    const { kind, weekdays, date, startTime, endTime } = hoursForm;
    if (kind === "recurring" && weekdays.length === 0) {
      setError("Choose at least one day.");
      return;
    }
    const saved = await save(async () => {
      for (const weekday of kind === "recurring" ? weekdays : [null]) {
        const result = await saveAvailabilityWindow({
          employeeId,
          kind,
          weekday,
          date,
          startTime,
          endTime,
          available: hoursForm.available === "yes",
        });
        if (!result.ok) return result;
        // Leave only the days that still need saving, so a retry adds nothing twice.
        setHoursForm((current) =>
          current ? { ...current, weekdays: current.weekdays.filter((day) => day !== weekday) } : current,
        );
      }
      return { ok: true };
    });
    if (!saved) return;
    setHoursForm(null);
    setNotice("Saved. Your manager sees this when planning the week.");
  }

  async function submitTimeOff(event: React.FormEvent) {
    event.preventDefault();
    if (!timeOffForm) return;
    if (timeOffForm.partOfDay && (!timeOffForm.startTime || !timeOffForm.endTime)) {
      setError("Enter the time you need off, or choose whole days.");
      return;
    }
    const saved = await save(() =>
      requestTimeOff({
        employeeId,
        startDate: timeOffForm.startDate,
        endDate: timeOffForm.partOfDay
          ? timeOffForm.startDate
          : timeOffForm.endDate || timeOffForm.startDate,
        startTime: timeOffForm.partOfDay ? timeOffForm.startTime : "",
        endTime: timeOffForm.partOfDay ? timeOffForm.endTime : "",
        reason: timeOffForm.reason,
      }),
    );
    if (!saved) return;
    setTimeOffForm(null);
    setNotice("Request sent. Your manager still needs to approve it.");
  }

  async function confirmRemove() {
    if (!pendingRemove) return;
    const target = pendingRemove;
    const removed = await save(() =>
      target.type === "timeOff"
        ? cancelTimeOff(target.id, employeeId)
        : removeAvailabilityWindow(target.id, employeeId),
    );
    setPendingRemove(null);
    if (removed) setNotice("Removed.");
  }

  const formOpen = hoursForm !== null || timeOffForm !== null;

  return (
    <div>
      <PageHeader
        title="Availability"
        description="Tell your manager when you can work. They see it when they plan the week."
      />

      {notice ? <Notice tone="success">{notice}</Notice> : null}
      {error && !formOpen ? <Notice tone="error">{error}</Notice> : null}

      {loading ? (
        <LoadingState variant="cards" rows={2} label="Loading your availability" />
      ) : (
        <div className="grid gap-10 lg:grid-cols-[1.4fr_1fr] lg:items-start">
          <section>
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold tracking-tight">Your usual week</h3>
              <Button size="sm" onClick={() => openHours({ weekdays: [1, 2, 3, 4, 5] })}>
                Add hours
              </Button>
            </div>
            <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
              {WEEKDAYS.map((day) => {
                const items = windows
                  .filter((item) => item.kind === "recurring" && item.weekday === day.value)
                  .sort((a, b) => a.startTime.localeCompare(b.startTime));
                return (
                  <li key={day.value} className="flex min-h-14 items-center gap-3 px-4 py-2">
                    <span className="w-24 shrink-0 font-medium">{day.label}</span>
                    <div className="flex min-w-0 flex-1 flex-wrap gap-2">
                      {items.length === 0 ? (
                        <span className="text-sm text-muted">Nothing set</span>
                      ) : (
                        items.map((item) => (
                          <WindowChip
                            key={item.id}
                            item={item}
                            onRemove={() =>
                              setPendingRemove({
                                type: "hours",
                                id: item.id,
                                label: `${day.label} ${formatTimeRange(item.startTime, item.endTime)}`,
                              })
                            }
                          />
                        ))
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Add hours on ${day.label}`}
                      onClick={() => openHours({ weekdays: [day.value] })}
                    >
                      Add
                    </Button>
                  </li>
                );
              })}
            </ul>

            <div className="mt-8 mb-3 flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold tracking-tight">Different on one date</h3>
              <Button size="sm" variant="secondary" onClick={() => openHours({ kind: "date" })}>
                Add a date
              </Button>
            </div>
            {dated.length === 0 ? (
              <p className="text-muted">Add a date when your usual week does not apply.</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
                {dated.map((item) => (
                  <li key={item.id} className="flex min-h-14 flex-wrap items-center gap-3 px-4 py-2">
                    <span className="w-24 shrink-0 font-medium">{formatShiftDay(item.date ?? "")}</span>
                    <WindowChip
                      item={item}
                      onRemove={() =>
                        setPendingRemove({
                          type: "hours",
                          id: item.id,
                          label: `${formatShiftDay(item.date ?? "")} ${formatTimeRange(item.startTime, item.endTime)}`,
                        })
                      }
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <div className="mb-3 flex items-center justify-between gap-3">
              <h3 className="text-lg font-bold tracking-tight">Time off</h3>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setError(null);
                  setNotice(null);
                  setTimeOffForm(emptyTimeOff);
                }}
              >
                Request time off
              </Button>
            </div>
            {requests.length === 0 ? (
              <p className="text-muted">You have not asked for any time off.</p>
            ) : (
              <ul className="divide-y divide-border rounded-lg border border-border bg-surface">
                {requests.map((request) => (
                  <li key={request.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="font-medium">
                        {formatShiftDay(request.startDate)}
                        {request.endDate !== request.startDate
                          ? ` – ${formatShiftDay(request.endDate)}`
                          : ""}
                      </p>
                      {request.startTime && request.endTime ? (
                        <p className="text-sm text-muted">
                          {formatTimeRange(request.startTime, request.endTime)}
                        </p>
                      ) : null}
                      {request.reason ? (
                        <p className="truncate text-sm text-muted">{request.reason}</p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Badge
                        variant={
                          request.status === "approved"
                            ? "success"
                            : request.status === "rejected"
                              ? "cancelled"
                              : "pending"
                        }
                      >
                        {request.status === "approved"
                          ? "Approved"
                          : request.status === "rejected"
                            ? "Rejected"
                            : "Waiting"}
                      </Badge>
                      {request.status === "pending" ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() =>
                            setPendingRemove({
                              type: "timeOff",
                              id: request.id,
                              label: "this time-off request",
                            })
                          }
                        >
                          Cancel
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      <Modal
        open={hoursForm !== null}
        onClose={() => {
          if (!saveLock.current) setHoursForm(null);
        }}
        title={hoursForm?.kind === "date" ? "Add a date" : "Add hours"}
      >
        {hoursForm ? (
          <form className="grid gap-5" onSubmit={submitHours}>
            <Segmented
              label="Can you work?"
              value={hoursForm.available}
              options={[
                { value: "yes", label: "I can work" },
                { value: "no", label: "I can't work" },
              ]}
              onChange={(available) => setHoursForm({ ...hoursForm, available })}
            />
            {hoursForm.kind === "recurring" ? (
              <fieldset>
                <legend className="mb-1.5 text-sm font-medium text-soft">Every week on</legend>
                <div className="grid grid-cols-7 gap-1.5">
                  {WEEKDAYS.map((day) => {
                    const selected = hoursForm.weekdays.includes(day.value);
                    return (
                      <button
                        key={day.value}
                        type="button"
                        aria-pressed={selected}
                        aria-label={day.label}
                        onClick={() =>
                          setHoursForm({
                            ...hoursForm,
                            weekdays: selected
                              ? hoursForm.weekdays.filter((value) => value !== day.value)
                              : [...hoursForm.weekdays, day.value],
                          })
                        }
                        className={cn(
                          "min-h-11 rounded-md border text-sm font-medium transition-colors",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-night",
                          selected
                            ? "border-foreground bg-foreground text-white"
                            : "border-border text-muted hover:border-muted",
                        )}
                      >
                        {day.label.slice(0, 2)}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            ) : (
              <Input
                label="Date"
                name="availability-date"
                type="date"
                value={hoursForm.date}
                onChange={(event) => setHoursForm({ ...hoursForm, date: event.target.value })}
              />
            )}
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="From"
                name="availability-start"
                type="time"
                value={hoursForm.startTime}
                onChange={(event) => setHoursForm({ ...hoursForm, startTime: event.target.value })}
              />
              <Input
                label="Until"
                name="availability-end"
                type="time"
                value={hoursForm.endTime}
                onChange={(event) => setHoursForm({ ...hoursForm, endTime: event.target.value })}
              />
            </div>
            {hoursForm.endTime && hoursForm.endTime < hoursForm.startTime ? (
              <p className="-mt-3 text-sm text-muted">Ends the next morning.</p>
            ) : null}
            {error ? <Notice tone="error" className="mb-0">{error}</Notice> : null}
            <Button type="submit" loading={saving}>
              Save
            </Button>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={timeOffForm !== null}
        onClose={() => {
          if (!saveLock.current) setTimeOffForm(null);
        }}
        title="Request time off"
      >
        {timeOffForm ? (
          <form className="grid gap-5" onSubmit={submitTimeOff}>
            <Segmented
              label="How long"
              value={timeOffForm.partOfDay ? "part" : "days"}
              options={[
                { value: "days", label: "Whole days" },
                { value: "part", label: "Part of a day" },
              ]}
              onChange={(value) => setTimeOffForm({ ...timeOffForm, partOfDay: value === "part" })}
            />
            <div className={cn("grid gap-3", !timeOffForm.partOfDay && "grid-cols-2")}>
              <Input
                label={timeOffForm.partOfDay ? "Date" : "First day"}
                name="time-off-start"
                type="date"
                value={timeOffForm.startDate}
                onChange={(event) => setTimeOffForm({ ...timeOffForm, startDate: event.target.value })}
              />
              {timeOffForm.partOfDay ? null : (
                <Input
                  label="Last day"
                  name="time-off-end"
                  type="date"
                  min={timeOffForm.startDate || undefined}
                  value={timeOffForm.endDate}
                  onChange={(event) => setTimeOffForm({ ...timeOffForm, endDate: event.target.value })}
                />
              )}
            </div>
            {timeOffForm.partOfDay ? (
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="From"
                  name="time-off-from"
                  type="time"
                  value={timeOffForm.startTime}
                  onChange={(event) => setTimeOffForm({ ...timeOffForm, startTime: event.target.value })}
                />
                <Input
                  label="Until"
                  name="time-off-until"
                  type="time"
                  value={timeOffForm.endTime}
                  onChange={(event) => setTimeOffForm({ ...timeOffForm, endTime: event.target.value })}
                />
              </div>
            ) : null}
            <Input
              label="Note for your manager (optional)"
              name="time-off-note"
              maxLength={200}
              value={timeOffForm.reason}
              onChange={(event) => setTimeOffForm({ ...timeOffForm, reason: event.target.value })}
            />
            {error ? <Notice tone="error" className="mb-0">{error}</Notice> : null}
            <Button type="submit" loading={saving}>
              Send request
            </Button>
          </form>
        ) : null}
      </Modal>

      <Modal
        open={pendingRemove !== null}
        onClose={() => {
          if (!saveLock.current) setPendingRemove(null);
        }}
        title={`Remove ${pendingRemove?.label ?? ""}?`}
        description="Shifts you already accepted stay as they are."
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={saving} onClick={() => setPendingRemove(null)}>
            Keep it
          </Button>
          <Button variant="danger" loading={saving} onClick={() => void confirmRemove()}>
            Remove
          </Button>
        </div>
      </Modal>
    </div>
  );
}

function WindowChip({ item, onRemove }: { item: AvailabilityWindow; onRemove: () => void }) {
  const range = formatTimeRange(item.startTime, item.endTime);
  return (
    <span
      className={cn(
        "inline-flex items-center rounded border text-sm font-medium",
        item.available ? "border-ok/25 bg-ok-soft text-ok" : "border-warn/30 bg-warn-soft text-warn",
      )}
    >
      <span className="py-1.5 pl-2.5">
        {item.available ? "" : "Not "}
        {range}
      </span>
      <button
        type="button"
        aria-label={`Remove ${range}`}
        onClick={onRemove}
        className="flex h-9 w-9 items-center justify-center rounded text-base leading-none hover:bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-night"
      >
        ×
      </button>
    </span>
  );
}
