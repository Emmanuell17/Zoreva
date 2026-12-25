"use client";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { useScheduleSave } from "@/hooks/use-schedule-save";
import { retryScheduleSave } from "@/lib/company/store";

export function ScheduleSaveBanner() {
  const status = useScheduleSave();
  // Saving is normal and needs no attention. A failed save does.
  if (status.phase !== "failed") return null;

  return (
    <Notice tone="warning" className="flex flex-wrap items-center justify-between gap-2">
      <p>{status.message}</p>
      <Button size="sm" variant="secondary" onClick={() => void retryScheduleSave()}>
        Try again
      </Button>
    </Notice>
  );
}
