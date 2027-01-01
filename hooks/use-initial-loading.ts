"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/**
 * True only while the server-rendered page hydrates. Schedule data lives in the
 * browser, so the server has nothing real to show. Moving between pages after
 * that is immediate.
 */
export function useInitialLoading(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => false,
    () => true,
  );
}
