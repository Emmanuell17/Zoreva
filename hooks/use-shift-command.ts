"use client";

import { useCallback, useRef, useState } from "react";

type ShiftCommandResult =
  | { ok: true; message: string }
  | { ok: false; reason: string };

type ShiftCommand = {
  key: string;
  action: () => Promise<ShiftCommandResult>;
};

export function useShiftCommand() {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [failed, setFailed] = useState<ShiftCommand | null>(null);
  const pendingRef = useRef<string | null>(null);

  const run = useCallback(async (key: string, action: ShiftCommand["action"]) => {
    if (pendingRef.current) return;
    pendingRef.current = key;
    setPending(key);
    setError(null);
    setSuccess(null);
    setFailed(null);
    try {
      const result = await action();
      if (result.ok) {
        setSuccess(result.message);
        return;
      }
      setError(result.reason);
      setFailed({ key, action });
    } catch {
      setError("Could not save the shift. Check your connection and try again.");
      setFailed({ key, action });
    } finally {
      pendingRef.current = null;
      setPending(null);
    }
  }, []);

  const retry = useCallback(() => {
    if (failed) void run(failed.key, failed.action);
  }, [failed, run]);

  return { pending, error, success, canRetry: failed !== null, run, retry };
}
