"use client";

import { useSyncExternalStore } from "react";
import { CopyButton } from "@/components/ui/copy-button";
import { useCompany } from "@/hooks/use-company";
import { formatJoinCode, joinPathForCode } from "@/lib/company/join-code";

export function InviteTeam() {
  const company = useCompany();
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
  if (!company?.joinCode) return null;

  const code = formatJoinCode(company.joinCode);
  return (
    <section className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-lg border border-border bg-surface p-4">
      <div>
        <h3 className="text-sm font-medium text-muted">Team code</h3>
        <p className="text-xl font-bold tracking-wide">{code}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <CopyButton text={code} label="Copy code" variant="secondary" />
        {origin ? (
          <CopyButton
            text={`${origin}${joinPathForCode(code)}`}
            label="Copy invite link"
            copiedLabel="Link copied"
            variant="secondary"
          />
        ) : null}
      </div>
    </section>
  );
}
