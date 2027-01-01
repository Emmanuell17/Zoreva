import Image from "next/image";
import { LandingAccount } from "@/components/landing/landing-account";
import { WeekBoard } from "@/components/landing/week-board";
import { LegalLinks } from "@/components/layout/legal-links";
import { Wordmark } from "@/components/ui/wordmark";
import { VENUES } from "@/lib/company/venues";
import { shiftTone, toneBlock } from "@/lib/shift-tone";
import { cn } from "@/lib/utils";

const STEPS = [
  {
    title: "People say when they can work",
    body: "Chefs, servers and bar staff set their usual week once, then change single dates when life gets in the way.",
  },
  {
    title: "You plan the week",
    body: "Add shifts for the kitchen, the floor and the bar, or copy last week. It stays a draft that only you can see.",
  },
  {
    title: "You publish it",
    body: "The team sees the week and picks the open shifts. You can also place people yourself.",
  },
  {
    title: "They confirm",
    body: "A striped name turns solid when that person says they are coming.",
  },
  {
    title: "You approve the hours",
    body: "After the shift, people send the hours they worked. You approve or correct them, then download them for payroll.",
  },
];

const RULES = [
  {
    title: "The same person in two places",
    body: "Zoreva stops anyone from holding two shifts that overlap, including a late close that runs into the next morning.",
  },
  {
    title: "Too many people on one shift",
    body: "When two people go for the last spot at the same moment, one of them gets it.",
  },
  {
    title: "Work during approved time off",
    body: "Once you approve time off, you can't put that person on a shift in those days by mistake.",
  },
];

/** Monday to Sunday on a 24-hour line. Hours are [start, end]. */
const USUAL_WEEK: Array<{ day: string; hours: [number, number] | null }> = [
  { day: "Mon", hours: [6, 14] },
  { day: "Tue", hours: [6, 14] },
  { day: "Wed", hours: null },
  { day: "Thu", hours: [12, 22] },
  { day: "Fri", hours: [12, 22] },
  { day: "Sat", hours: [8, 18] },
  { day: "Sun", hours: null },
];

const clock = (hour: number) => `${String(hour).padStart(2, "0")}:00`;

export function LandingPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <Wordmark className="text-xl" />
        <LandingAccount placement="nav" />
      </header>

      <main className="flex-1">
        <section className="mx-auto w-full max-w-6xl px-4 pt-10 pb-16 sm:px-6 sm:pt-16 sm:pb-24">
          <h1 className="max-w-4xl text-5xl leading-[0.98] font-extrabold tracking-[-0.035em] text-balance sm:text-7xl">
            Know who&apos;s coming to work.
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-soft sm:text-xl">
            Weekly rotas for restaurants, cafés, bars and hotels. Plan each area around when your
            team can work, and see who has confirmed before service starts.
          </p>
          <LandingAccount placement="hero" />
          <div className="mt-12 sm:mt-16">
            <WeekBoard />
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 pb-16 sm:px-6 sm:pb-24">
          <h2 className="max-w-2xl text-3xl leading-tight font-extrabold tracking-tight text-balance sm:text-4xl">
            Built for food and hospitality
          </h2>
          <p className="mt-4 max-w-xl text-lg leading-relaxed text-soft">
            Tell us what kind of place you run, and Zoreva suggests its areas and usual shifts. You
            can change all of them.
          </p>
          <ul className="mt-10 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 sm:gap-x-5 sm:gap-y-8">
            {VENUES.map((venue) => (
              <li key={venue.id}>
                <Image
                  src={`/venues/${venue.id}.webp`}
                  alt=""
                  width={600}
                  height={400}
                  sizes="(min-width: 1152px) 360px, (min-width: 640px) 33vw, 50vw"
                  className="aspect-[3/2] w-full rounded-lg object-cover"
                />
                <h3 className="mt-3 leading-tight font-bold sm:text-lg">{venue.name}</h3>
                <p className="mt-1 text-sm leading-snug text-muted">{venue.staff}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="bg-surface">
          <div className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
            <h2 className="max-w-sm text-3xl leading-tight font-extrabold tracking-tight text-balance sm:text-4xl">
              From &ldquo;who can work?&rdquo; to a full week
            </h2>
            <ol className="divide-y divide-border border-y border-border">
              {STEPS.map((step, index) => (
                <li key={step.title} className="grid grid-cols-[2.5rem_1fr] py-5">
                  <span className="text-xl font-extrabold text-night">{index + 1}</span>
                  <div>
                    <h3 className="text-xl font-bold tracking-tight">{step.title}</h3>
                    <p className="mt-1 max-w-lg text-soft">{step.body}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto grid w-full max-w-6xl gap-10 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-[1.4fr_1fr] lg:items-center lg:gap-16">
          <UsualWeek />
          <div className="max-lg:order-first">
            <h2 className="text-3xl leading-tight font-extrabold tracking-tight text-balance sm:text-4xl">
              Availability comes first
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-soft">
              Your team&apos;s hours sit next to the plan. If you put someone on a shift outside the
              hours they gave you, Zoreva tells you before it saves.
            </p>
          </div>
        </section>

        <section className="bg-night text-white">
          <div className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
            <h2 className="max-w-2xl text-3xl leading-tight font-extrabold tracking-tight text-balance sm:text-4xl">
              Three mistakes Zoreva won&apos;t let through
            </h2>
            <dl className="mt-10 grid gap-8 md:grid-cols-3 md:gap-10">
              {RULES.map((rule) => (
                <div key={rule.title}>
                  <dt className="text-xl font-bold tracking-tight">{rule.title}</dt>
                  <dd className="mt-2 leading-relaxed text-white/80">{rule.body}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-12 max-w-2xl border-t border-white/25 pt-6 leading-relaxed text-white/80">
              Weeks start on Monday, times use the 24-hour clock, and every shift follows your
              company&apos;s own time zone, summer time included.
            </p>
          </div>
        </section>

        <section className="mx-auto w-full max-w-6xl px-4 py-16 sm:px-6 sm:py-24">
          <h2 className="max-w-2xl text-4xl leading-tight font-extrabold tracking-tight text-balance sm:text-5xl">
            Bring your team in with one code
          </h2>
          <p className="mt-4 max-w-xl text-lg leading-relaxed text-soft">
            Set up your venue, then share the code or the invite link. Zoreva runs in the browser,
            so nobody has to install anything.
          </p>
          <LandingAccount placement="footer" />
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-6 text-sm text-muted sm:px-6">
          <Wordmark className="text-base text-foreground" />
          <LegalLinks />
        </div>
      </footer>
    </div>
  );
}

function UsualWeek() {
  return (
    <figure className="rounded-xl border border-border bg-surface p-4 sm:p-6">
      <figcaption className="mb-4 font-bold">Lena&apos;s usual week</figcaption>
      <ul className="space-y-2">
        {USUAL_WEEK.map(({ day, hours }) => (
          <li key={day} className="grid grid-cols-[2.75rem_1fr] items-center gap-2">
            <span className="text-sm font-medium text-muted">{day}</span>
            <div className="relative h-9 rounded-md bg-raised">
              {hours ? (
                <span
                  className={cn(
                    "absolute inset-y-0 flex items-center justify-center rounded-md text-xs font-semibold whitespace-nowrap sm:text-sm",
                    toneBlock[shiftTone(clock(hours[0]))],
                  )}
                  style={{
                    left: `${(hours[0] / 24) * 100}%`,
                    width: `${((hours[1] - hours[0]) / 24) * 100}%`,
                  }}
                >
                  {clock(hours[0])} – {clock(hours[1])}
                </span>
              ) : (
                <span className="flex h-full items-center px-3 text-sm text-muted">Can&apos;t work</span>
              )}
            </div>
          </li>
        ))}
      </ul>
      <div aria-hidden className="mt-2 ml-[3.25rem] flex justify-between text-xs text-muted">
        {[0, 6, 12, 18, 24].map((hour) => (
          <span key={hour}>{clock(hour)}</span>
        ))}
      </div>
    </figure>
  );
}
