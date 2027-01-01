import { toneBlock, toneHatched, type ShiftTone } from "@/lib/shift-tone";
import { cn } from "@/lib/utils";

type PersonChipProps = {
  name: string;
  tone: ShiftTone;
  confirmed: boolean;
  className?: string;
};

/** Solid when the person is set, hatched while their confirmation is missing. */
export function PersonChip({ name, tone, confirmed, className }: PersonChipProps) {
  return (
    <span
      className={cn(
        "block truncate rounded border px-1.5 py-0.5 text-xs font-medium",
        confirmed ? cn("border-transparent", toneBlock[tone]) : toneHatched[tone],
        className,
      )}
    >
      {name}
      <span className="sr-only">{confirmed ? "" : ", not confirmed yet"}</span>
    </span>
  );
}
