import { useId } from "react";
import { Input } from "@/components/ui/input";
import { MAX_AREA_LENGTH } from "@/lib/shifts/areas";

type AreaInputProps = {
  name: string;
  value: string;
  suggestions: string[];
  error?: string;
  onChange: (value: string) => void;
};

/** Suggests the known areas, and accepts any other. */
export function AreaInput({ name, value, suggestions, error, onChange }: AreaInputProps) {
  const listId = useId();
  return (
    <>
      <Input
        label="Area (optional)"
        name={name}
        list={listId}
        autoComplete="off"
        maxLength={MAX_AREA_LENGTH}
        placeholder={suggestions.length > 0 ? `e.g. ${suggestions.slice(0, 2).join(" or ")}` : undefined}
        value={value}
        error={error}
        onChange={(event) => onChange(event.target.value)}
      />
      <datalist id={listId}>
        {suggestions.map((area) => (
          <option key={area} value={area} />
        ))}
      </datalist>
    </>
  );
}
