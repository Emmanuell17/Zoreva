/** Gemini analyses a company can start each day. firestore.rules enforces the same number. */
export const ADVISOR_DAILY_LIMIT = 10;

const DAY_MS = 24 * 60 * 60 * 1000;

/** Whole days since 1970 in UTC, so the limit resets at midnight UTC. */
export function usageDay(now: number): number {
  return Math.floor(now / DAY_MS);
}
