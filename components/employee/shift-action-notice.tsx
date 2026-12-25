"use client";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

export function ShiftActionNotice({
  error,
  success,
  onRetry,
}: {
  error: string | null;
  success: string | null;
  onRetry: (() => void) | null;
}) {
  if (error) {
    return (
      <Notice tone="error" className="flex flex-wrap items-center justify-between gap-2">
        <p>{error}</p>
        {onRetry ? (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            Try again
          </Button>
        ) : null}
      </Notice>
    );
  }

  return success ? <Notice tone="success">{success}</Notice> : null;
}
