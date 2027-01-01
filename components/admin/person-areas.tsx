"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useCompany } from "@/hooks/use-company";
import { updatePersonAreas } from "@/lib/company/store";
import { areaKey, areaLabel, knownAreas, MAX_AREA_LENGTH, MAX_PERSON_AREAS } from "@/lib/shifts/areas";
import { cn } from "@/lib/utils";
import type { User } from "@/types";

export function PersonAreas({ person, onClose }: { person: User; onClose: () => void }) {
  const known = knownAreas(useCompany());
  const [chosen, setChosen] = useState<string[]>(person.areas ?? []);
  const [other, setOther] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const options = [...new Set([...known.map(areaKey), ...chosen])];

  function withOther(): string[] {
    const key = areaKey(other);
    return key && !chosen.includes(key) ? [...chosen, key] : chosen;
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError(null);
    const result = await updatePersonAreas(person.id, withOther());
    if (result.ok) {
      onClose();
      return;
    }
    setError(result.reason);
    setSaving(false);
  }

  return (
    <Modal
      open
      onClose={() => {
        if (!saving) onClose();
      }}
      title={`Where does ${person.name} work?`}
      description="They can only pick shifts in these areas, and shifts without an area. Choose none to let them pick any shift."
    >
      <form className="grid gap-4" onSubmit={save}>
        <div role="group" aria-label="Areas" className="flex flex-wrap gap-2">
          {options.map((key) => {
            const selected = chosen.includes(key);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={selected}
                disabled={saving}
                onClick={() =>
                  setChosen(selected ? chosen.filter((item) => item !== key) : [...chosen, key])
                }
                className={cn(
                  "min-h-11 rounded-md border px-3.5 text-sm font-medium transition-colors",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-night",
                  selected
                    ? "border-foreground bg-foreground text-white"
                    : "border-border text-soft hover:border-muted",
                )}
              >
                {areaLabel(key, known)}
              </button>
            );
          })}
        </div>
        <div className="flex items-end gap-2">
          <Input
            label="Another area"
            name="otherArea"
            autoComplete="off"
            maxLength={MAX_AREA_LENGTH}
            value={other}
            disabled={saving}
            onChange={(event) => setOther(event.target.value)}
          />
          <Button
            type="button"
            variant="secondary"
            disabled={saving || !areaKey(other) || chosen.length >= MAX_PERSON_AREAS}
            onClick={() => {
              setChosen(withOther());
              setOther("");
            }}
          >
            Add
          </Button>
        </div>
        <p className="text-sm text-muted">
          Shifts they are already on stay as they are. You can still put them on any shift yourself.
        </p>
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}
