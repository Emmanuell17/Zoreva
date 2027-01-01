import { Badge } from "@/components/ui/badge";
import { shiftTone, toneBlock } from "@/lib/shift-tone";
import { cn, formatDayLabel, formatTimeRange } from "@/lib/utils";

type ShiftCardProps = {
  date: string | Date;
  startTime: string;
  endTime: string;
  label?: string | null;
  note?: string | null;
  badges?: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
};

export function ShiftTime({
  startTime,
  endTime,
  className,
}: {
  startTime: string;
  endTime: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex shrink-0 flex-col justify-center rounded-md px-3 py-2 text-center",
        toneBlock[shiftTone(startTime)],
        className,
      )}
    >
      <span className="text-lg leading-tight font-bold">{startTime}</span>
      <span className="text-sm leading-tight">{endTime}</span>
      <span className="sr-only">{formatTimeRange(startTime, endTime)}</span>
    </div>
  );
}

export function ShiftCard({
  date,
  startTime,
  endTime,
  label,
  note,
  badges,
  meta,
  actions,
}: ShiftCardProps) {
  return (
    <article className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-3 sm:gap-4">
        <ShiftTime startTime={startTime} endTime={endTime} className="w-20" />
        <div className="min-w-0 flex-1 self-center">
          <p className="font-bold tracking-tight text-foreground">{formatDayLabel(date)}</p>
          {label ? <p className="text-sm text-muted">{label}</p> : null}
          {meta ? <div className="mt-1 text-sm text-muted">{meta}</div> : null}
          {note ? <p className="mt-1 text-sm leading-relaxed text-soft">{note}</p> : null}
        </div>
        {badges ? <div className="flex shrink-0 flex-wrap justify-end gap-1.5">{badges}</div> : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2 max-sm:[&>button]:flex-1">{actions}</div>
      ) : null}
    </article>
  );
}

export function SpotsBadge({ remaining, slots }: { remaining: number; slots: number }) {
  if (remaining <= 0) {
    return <Badge variant="cancelled">Full</Badge>;
  }

  return (
    <Badge variant="default">
      {remaining} {remaining === 1 ? "spot" : "spots"} left
      <span className="sr-only">{` of ${slots}`}</span>
    </Badge>
  );
}
