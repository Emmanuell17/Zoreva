import Image from "next/image";
import { OTHER_VENUE, VENUES, type Venue } from "@/lib/company/venues";
import { cn } from "@/lib/utils";

type VenuePickerProps = {
  value: string;
  onChange: (venue: Venue) => void;
};

const card =
  "relative block cursor-pointer overflow-hidden rounded-lg border bg-surface transition-colors has-focus-visible:ring-2 has-focus-visible:ring-night has-focus-visible:ring-offset-2";

export function VenuePicker({ value, onChange }: VenuePickerProps) {
  return (
    <fieldset>
      <legend className="sr-only">What kind of place do you run?</legend>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4">
        {VENUES.map((venue) => (
          <Option key={venue.id} venue={venue} checked={value === venue.id} onChange={onChange} photo />
        ))}
        <Option
          venue={OTHER_VENUE}
          checked={value === OTHER_VENUE.id}
          onChange={onChange}
          className="sm:col-span-full"
        />
      </div>
    </fieldset>
  );
}

function Option({
  venue,
  checked,
  onChange,
  photo = false,
  className,
}: {
  venue: Venue;
  checked: boolean;
  onChange: (venue: Venue) => void;
  photo?: boolean;
  className?: string;
}) {
  return (
    <label
      className={cn(
        card,
        checked ? "border-night ring-1 ring-night" : "border-border hover:border-muted",
        className,
      )}
    >
      <input
        type="radio"
        name="venue"
        value={venue.id}
        checked={checked}
        onChange={() => onChange(venue)}
        className="sr-only"
      />
      {photo ? (
        <Image
          src={`/venues/${venue.id}.webp`}
          alt=""
          width={600}
          height={400}
          sizes="(min-width: 640px) 240px, 50vw"
          className="aspect-[3/2] w-full object-cover"
        />
      ) : null}
      {checked ? (
        <span
          aria-hidden
          className="absolute top-2 right-2 flex size-6 items-center justify-center rounded-full bg-night text-sm font-bold text-white"
        >
          ✓
        </span>
      ) : null}
      <span className="block p-3">
        <span className="block leading-tight font-bold">{venue.name}</span>
        <span className="mt-1 block text-sm leading-snug text-muted">{venue.staff}</span>
      </span>
    </label>
  );
}
