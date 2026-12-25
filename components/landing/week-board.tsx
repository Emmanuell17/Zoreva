"use client";

import { useState } from "react";
import { toneBlock, toneHatched, type ShiftTone } from "@/lib/shift-tone";
import { cn } from "@/lib/utils";

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

type Row = {
  tone: ShiftTone;
  name: string;
  time: string;
  /** Two spots a day. `null` is a spot nobody has taken. */
  people: Array<[string | null, string | null]>;
};

const ROWS: Row[] = [
  {
    tone: "morning",
    name: "Morning",
    time: "06:00 – 14:00",
    people: [["Aoife", "Mateusz"], ["Aoife", "Inès"], ["Jonas", "Mateusz"], ["Aoife", "Jonas"], ["Inès", "Mateusz"], ["Jonas", null], ["Inès", "Aoife"]],
  },
  {
    tone: "afternoon",
    name: "Afternoon",
    time: "14:00 – 22:00",
    people: [["Chiara", "Elif"], ["Chiara", "Tomás"], ["Elif", null], ["Tomás", "Chiara"], ["Elif", "Tomás"], ["Chiara", "Elif"], ["Tomás", null]],
  },
  {
    tone: "night",
    name: "Night",
    time: "22:00 – 06:00",
    people: [["Sanne", null], ["Sanne", "Nikos"], ["Nikos", "Sanne"], ["Nikos", null], ["Sanne", "Nikos"], ["Nikos", "Sanne"], ["Sanne", null]],
  },
];

const WAITING = ["morning-1-1", "morning-3-1", "morning-4-0", "afternoon-0-1", "afternoon-3-0", "afternoon-5-1", "night-2-0", "night-4-1"];

const TOTAL = ROWS.reduce(
  (sum, row) => sum + row.people.flat().filter((person) => person !== null).length,
  0,
);

/** Phones show Monday to Wednesday. The rest of the week appears from `md` up. */
function dayVisibility(day: number): string {
  return day > 2 ? "hidden md:block" : "";
}

export function WeekBoard() {
  const [waiting, setWaiting] = useState<string[]>(WAITING);
  const confirmed = TOTAL - waiting.length;

  function toggle(id: string) {
    setWaiting((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  }

  return (
    <section aria-label="Example week" className="rounded-xl border border-border bg-surface p-3 sm:p-6">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-6 gap-y-2 px-1">
        <p className="text-2xl font-extrabold tracking-tight sm:text-3xl" aria-live="polite">
          {confirmed} of {TOTAL} confirmed
        </p>
        <p className="text-sm text-muted">
          Example week<span className="md:hidden">, Monday to Wednesday shown</span>. Tap a striped name to
          confirm it.
        </p>
      </div>

      <div className="grid grid-cols-3 gap-x-1.5 gap-y-2 md:grid-cols-[7.5rem_repeat(7,minmax(0,1fr))] md:gap-x-2">
        <span className="hidden md:block" />
        {DAYS.map((day, index) => (
          <p key={day} className={cn("px-1 text-sm font-semibold text-muted", dayVisibility(index))}>
            {day}
          </p>
        ))}

        {ROWS.map((row) => (
          <div key={row.tone} className="contents">
            <p className="col-span-3 mt-2 flex items-baseline gap-2 px-1 md:col-span-1 md:mt-0 md:block md:self-center">
              <span className="font-bold">{row.name}</span>
              <span className="block text-sm text-muted">{row.time}</span>
            </p>
            {row.people.map((people, day) => (
              <div key={DAYS[day]} className={cn("space-y-1", dayVisibility(day))}>
                {people.map((person, spot) => {
                  const id = `${row.tone}-${day}-${spot}`;
                  if (!person) {
                    return (
                      <p
                        key={id}
                        className="flex h-11 items-center rounded-md border border-dashed border-muted/50 px-2 text-sm text-muted md:h-10"
                      >
                        Open
                      </p>
                    );
                  }
                  const isConfirmed = !waiting.includes(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-pressed={isConfirmed}
                      aria-label={`${person}, ${DAYS[day]} ${row.name.toLowerCase()}, confirmed`}
                      onClick={() => toggle(id)}
                      className={cn(
                        "flex h-11 w-full items-center truncate rounded-md border px-2 text-left text-sm font-semibold transition-colors md:h-10",
                        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-night focus-visible:ring-offset-2",
                        isConfirmed ? cn("border-transparent", toneBlock[row.tone]) : toneHatched[row.tone],
                      )}
                    >
                      {person}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
