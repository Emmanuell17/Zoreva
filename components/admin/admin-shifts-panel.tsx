"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { CreateShiftForm } from "@/components/admin/create-shift-form";
import { InviteTeam } from "@/components/admin/invite-team";
import { ShiftDetails } from "@/components/admin/shift-details";
import { ScheduleSaveBanner } from "@/components/schedule/schedule-save-banner";
import { PersonChip } from "@/components/shifts/person-chip";
import { Button } from "@/components/ui/button";
import { LoadingState } from "@/components/ui/loading-state";
import { Modal } from "@/components/ui/modal";
import { Notice } from "@/components/ui/notice";
import { useBusinessTimeZone } from "@/hooks/use-business-timezone";
import { useCompany } from "@/hooks/use-company";
import { useInitialLoading } from "@/hooks/use-initial-loading";
import { useSchedule } from "@/hooks/use-schedule";
import { isJoinedMember } from "@/lib/company/membership";
import { formatDay } from "@/lib/format-day";
import {
  coverageForShift,
  coverageForShifts,
  formatWeekRange,
  hasConfirmed,
  nextWeekKey,
  peopleOnShift,
  previousWeekKey,
  shiftsInWeek,
  weekDayKeys,
  weekStartKey,
} from "@/lib/rota/week";
import { getEmployeeName } from "@/lib/services";
import {
  copyPreviousWeek,
  createShifts,
  publishWeek,
  removeShift,
  updateShift,
} from "@/lib/services/schedule";
import { areaKey, uniqueAreas } from "@/lib/shifts/areas";
import { shiftTone, toneBlock } from "@/lib/shift-tone";
import { calendarDayKey, isPastShift, sortShifts } from "@/lib/shift-utils";
import { cn, formatTimeRange } from "@/lib/utils";
import type { Shift, ShiftSignup } from "@/types";

type Dialog =
  | { kind: "create"; date: string }
  | { kind: "details" | "edit" | "remove"; shiftId: string }
  | { kind: "publish" };

type Message = { text: string; tone: "success" | "error" };

function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function AdminShiftsPanel() {
  const loading = useInitialLoading();
  const company = useCompany();
  const timeZone = useBusinessTimeZone();
  const { shifts, signups } = useSchedule();
  const [weekStart, setWeekStart] = useState(() => weekStartKey(new Date()));
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [areaFilter, setAreaFilter] = useState("");
  const [message, setMessage] = useState<Message | null>(null);
  const [working, setWorking] = useState(false);
  const lock = useRef(false);

  const now = new Date();
  const today = calendarDayKey(now);
  const thisWeek = weekStartKey(now);
  const isPastWeek = weekStart < thisWeek;
  const days = weekDayKeys(weekStart);
  const weekShifts = sortShifts(shiftsInWeek(shifts, weekStart));
  const areas = uniqueAreas(weekShifts.map((shift) => shift.area)).sort((a, b) => a.localeCompare(b));
  // Another week may not use the chosen area, and then everything is shown.
  const activeArea = areas.find((area) => areaKey(area) === areaFilter);
  const shownShifts = activeArea
    ? weekShifts.filter((shift) => areaKey(shift.area) === areaFilter)
    : weekShifts;
  const coverage = coverageForShifts(shownShifts, signups);
  const drafts = weekShifts.filter((shift) => shift.status === "draft");
  const waiting = shownShifts
    .filter((shift) => shift.status !== "draft")
    .flatMap((shift) =>
      peopleOnShift(shift, signups).filter((id) => !hasConfirmed(shift, id, signups)),
    ).length;
  const hasLastWeek = shiftsInWeek(shifts, previousWeekKey(weekStart)).length > 0;
  const employees = company?.employees ?? [];
  const hasTeam = employees.some((employee) => isJoinedMember(employee, company?.id ?? ""));
  const activeShift =
    dialog && "shiftId" in dialog ? shifts.find((shift) => shift.id === dialog.shiftId) : undefined;

  const activeCount = activeShift ? peopleOnShift(activeShift, signups).length : 0;

  function showWeek(start: string) {
    setWeekStart(start);
    setMessage(null);
  }

  function openCreate(day?: string) {
    setMessage(null);
    setDialog({ kind: "create", date: day ?? (weekStart > today ? weekStart : today) });
  }

  async function run(work: () => Promise<Message>) {
    if (lock.current) return;
    lock.current = true;
    setWorking(true);
    setMessage(null);
    try {
      setMessage(await work());
    } catch {
      setMessage({ text: "Could not save this. Check your connection and try again.", tone: "error" });
    } finally {
      lock.current = false;
      setWorking(false);
      setDialog(null);
    }
  }

  const copyWeek = () =>
    run(async () => {
      const result = await copyPreviousWeek(weekStart);
      return result.ok
        ? { text: `Copied ${plural(result.created, "shift")} as a draft, without the people.`, tone: "success" }
        : { text: result.reason, tone: "error" };
    });

  const publish = () =>
    run(async () => {
      const result = await publishWeek(weekStart);
      return result.ok
        ? { text: `Published ${plural(result.published, "shift")}. Your team can see them now.`, tone: "success" }
        : { text: result.reason, tone: "error" };
    });

  const remove = (shiftId: string) =>
    run(async () => {
      const result = await removeShift(shiftId);
      return result.ok
        ? { text: "Shift removed.", tone: "success" }
        : { text: result.reason, tone: "error" };
    });

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="flex items-center gap-1">
          <WeekArrow label="Previous week" onClick={() => showWeek(previousWeekKey(weekStart))}>
            ‹
          </WeekArrow>
          <h2 className="min-w-36 text-center text-2xl font-extrabold tracking-tight">
            {formatWeekRange(weekStart)}
          </h2>
          <WeekArrow label="Next week" onClick={() => showWeek(nextWeekKey(weekStart))}>
            ›
          </WeekArrow>
          {weekStart !== thisWeek ? (
            <Button size="sm" variant="ghost" onClick={() => showWeek(thisWeek)}>
              This week
            </Button>
          ) : null}
        </div>
        {isPastWeek || weekShifts.length === 0 ? null : (
          <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>button]:flex-1">
            <Button variant={drafts.length > 0 ? "secondary" : "primary"} onClick={() => openCreate()}>
              Add shifts
            </Button>
            {drafts.length > 0 ? (
              <Button onClick={() => setDialog({ kind: "publish" })}>
                Publish {plural(drafts.length, "draft")}
              </Button>
            ) : null}
          </div>
        )}
      </div>

      <ScheduleSaveBanner />
      {message ? <Notice tone={message.tone}>{message.text}</Notice> : null}

      {loading ? (
        <LoadingState variant="cards" rows={3} label="Loading the week" />
      ) : (
        <>
          {hasTeam ? null : <InviteTeam />}

          {weekShifts.length === 0 ? (
            <section className="rounded-lg border border-border bg-surface px-5 py-12 text-center">
              <h3 className="text-xl font-extrabold tracking-tight">
                {isPastWeek ? "No shifts were planned this week" : "Nothing planned yet"}
              </h3>
              {isPastWeek ? null : (
                <>
                  <p className="mx-auto mt-1 max-w-md text-muted">
                    Shifts start as a draft. Your team sees them once you publish the week.
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    <Button onClick={() => openCreate()}>Add shifts</Button>
                    {hasLastWeek ? (
                      <Button variant="secondary" loading={working} onClick={() => void copyWeek()}>
                        Copy last week
                      </Button>
                    ) : null}
                  </div>
                </>
              )}
            </section>
          ) : (
            <>
              {areas.length > 1 ? (
                <div role="group" aria-label="Show an area" className="mb-4 flex flex-wrap gap-1.5">
                  {["", ...areas].map((area) => {
                    const selected = areaKey(area) === areaKey(activeArea);
                    return (
                      <button
                        key={area}
                        type="button"
                        aria-pressed={selected}
                        onClick={() => setAreaFilter(areaKey(area))}
                        className={cn(
                          "min-h-10 rounded-md border px-3 text-sm font-medium transition-colors",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-night",
                          selected
                            ? "border-foreground bg-foreground text-white"
                            : "border-border bg-surface text-soft hover:border-muted",
                        )}
                      >
                        {area || "All areas"}
                      </button>
                    );
                  })}
                </div>
              ) : null}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-1 text-sm">
                <p className="font-semibold">
                  {coverage.filled} of {coverage.headcount} spots filled
                  {waiting > 0 ? (
                    <span className="font-normal text-muted">, {waiting} not confirmed yet</span>
                  ) : null}
                </p>
                <p className="text-muted">Striped names have not confirmed yet.</p>
              </div>

              <div className="grid gap-4 lg:grid-cols-7 lg:gap-2">
                {days.map((day) => {
                  const items = shownShifts.filter((shift) => calendarDayKey(shift.date) === day);
                  const canAdd = day >= today;
                  return (
                    <section key={day} aria-label={formatDay(day, { weekday: "long", day: "numeric", month: "long" })}>
                      <div
                        className={cn(
                          "mb-1.5 flex min-h-9 items-center justify-between gap-1 border-b-2 pl-1",
                          day === today ? "border-foreground" : "border-border",
                        )}
                      >
                        <h3 className={cn("text-sm", day === today ? "font-extrabold" : "font-semibold text-soft")}>
                          {formatDay(day, { weekday: "short", day: "numeric" })}
                        </h3>
                        {canAdd ? (
                          <button
                            type="button"
                            aria-label={`Add a shift on ${formatDay(day, { weekday: "long" })}`}
                            onClick={() => openCreate(day)}
                            className="flex h-9 w-9 items-center justify-center rounded-md text-xl leading-none text-muted hover:bg-raised hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-night"
                          >
                            +
                          </button>
                        ) : null}
                      </div>
                      {items.length === 0 ? (
                        <p className="px-1 py-1 text-sm text-muted">No shifts</p>
                      ) : (
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-1">
                          {items.map((shift) => (
                            <ShiftBlock
                              key={shift.id}
                              shift={shift}
                              signups={signups}
                              finished={isPastShift(shift, now, timeZone)}
                              onOpen={() => {
                                setMessage(null);
                                setDialog({ kind: "details", shiftId: shift.id });
                              }}
                            />
                          ))}
                        </div>
                      )}
                    </section>
                  );
                })}
              </div>

              <div className="mt-6 flex flex-wrap gap-2">
                {hasLastWeek && !isPastWeek ? (
                  <Button size="sm" variant="ghost" loading={working} onClick={() => void copyWeek()}>
                    Copy last week into this one
                  </Button>
                ) : null}
                <Link
                  href="/admin/history"
                  className="inline-flex h-9 items-center rounded-md px-3 text-sm font-semibold text-muted hover:bg-raised hover:text-foreground"
                >
                  Finished shifts
                </Link>
              </div>
            </>
          )}
        </>
      )}

      {dialog?.kind === "create" || (dialog?.kind === "edit" && activeShift) ? (
        <CreateShiftForm
          key={dialog.kind === "create" ? dialog.date : activeShift?.id}
          shift={dialog.kind === "edit" ? activeShift : null}
          initialDate={dialog.kind === "create" ? dialog.date : today}
          onClose={() => setDialog(null)}
          onCreate={async (inputs) => {
            const result = await createShifts(inputs);
            if (!result.ok) return result;
            if (result.created.length === 0) {
              return { ok: false, reason: "Those shifts are already in this week." };
            }
            setMessage({
              text: `Added ${plural(result.created.length, "draft")}. Publish when the week is ready.`,
              tone: "success",
            });
            return { ok: true };
          }}
          onUpdate={updateShift}
        />
      ) : null}

      {dialog?.kind === "details" && activeShift ? (
        <ShiftDetails
          shift={activeShift}
          signups={signups}
          employees={employees}
          companyId={company?.id ?? ""}
          finished={isPastShift(activeShift, now, timeZone)}
          onClose={() => setDialog(null)}
          onEdit={() => setDialog({ kind: "edit", shiftId: activeShift.id })}
          onRemove={() => setDialog({ kind: "remove", shiftId: activeShift.id })}
        />
      ) : null}

      <Modal
        open={dialog?.kind === "publish" || (dialog?.kind === "remove" && Boolean(activeShift))}
        onClose={() => {
          if (!lock.current) setDialog(null);
        }}
        title={dialog?.kind === "publish" ? "Publish this week?" : "Remove this shift?"}
        description={
          dialog?.kind === "publish"
            ? "Your team will see these shifts and can take the open spots."
            : activeCount > 0
              ? `${plural(activeCount, "person is", "people are")} on this shift. They will be taken off, so let them know.`
              : "Nobody is on this shift yet."
        }
      >
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={working} onClick={() => setDialog(null)}>
            {dialog?.kind === "publish" ? "Not yet" : "Keep it"}
          </Button>
          {dialog?.kind === "publish" ? (
            <Button loading={working} onClick={() => void publish()}>
              Publish
            </Button>
          ) : (
            <Button
              variant="danger"
              loading={working}
              onClick={() => {
                if (activeShift) void remove(activeShift.id);
              }}
            >
              Remove shift
            </Button>
          )}
        </div>
      </Modal>
    </div>
  );
}

function WeekArrow({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="flex h-11 w-11 items-center justify-center rounded-md text-3xl leading-none text-soft hover:bg-raised focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-night"
    >
      {children}
    </button>
  );
}

function ShiftBlock({
  shift,
  signups,
  finished,
  onOpen,
}: {
  shift: Shift;
  signups: ShiftSignup[];
  finished: boolean;
  onOpen: () => void;
}) {
  const tone = shiftTone(shift.startTime);
  const { open } = coverageForShift(shift, signups);
  const isDraft = shift.status === "draft";

  return (
    <button
      type="button"
      onClick={onOpen}
      className={cn(
        "flex w-full flex-col overflow-hidden rounded-md border bg-surface text-left transition-colors hover:border-foreground",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-night",
        isDraft ? "border-dashed border-muted" : "border-border",
        finished && "opacity-65",
      )}
    >
      <span className={cn("block w-full px-2 py-1.5 text-sm font-bold", toneBlock[tone])}>
        {formatTimeRange(shift.startTime, shift.endTime)}
      </span>
      <span className="grid w-full gap-1 p-1.5">
        {shift.area ? (
          <span className="truncate px-0.5 text-sm font-semibold">{shift.area}</span>
        ) : null}
        {isDraft || shift.label ? (
          <span className="truncate px-0.5 text-xs text-muted">
            {[isDraft ? "Draft" : null, shift.label].filter(Boolean).join(" · ")}
          </span>
        ) : null}
        {peopleOnShift(shift, signups).map((employeeId) => (
          <PersonChip
              key={employeeId}
              name={getEmployeeName(employeeId)}
              tone={tone}
              confirmed={hasConfirmed(shift, employeeId, signups)}
            />
        ))}
        {open > 0 ? (
          <span className="rounded border border-dashed border-muted/60 px-1.5 py-0.5 text-xs text-muted">
            {open} open
          </span>
        ) : null}
      </span>
    </button>
  );
}
