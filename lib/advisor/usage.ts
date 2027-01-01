import { ADVISOR_DAILY_LIMIT, usageDay } from "@/lib/advisor/limits";
import { readFirestoreStrict, writeFirestoreIntegers } from "@/lib/auth/firestore-rest";

export type UsageIo = {
  read: () => Promise<Record<string, unknown> | null>;
  /** The rules refuse any count that is not exactly one more than the stored one. */
  write: (fields: Record<string, number>) => Promise<"saved" | "refused">;
  now: () => number;
};

const ATTEMPTS = 4;

/**
 * Counts one analysis before it starts, so parallel uploads cannot pass the limit.
 * Throws when the count cannot be saved. The caller must not run the analysis then.
 */
export async function takeAdvisorUse(io: UsageIo): Promise<boolean> {
  for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
    const current = await io.read();
    const day = usageDay(io.now());
    const used = current?.day === day ? Number(current.count) : 0;
    if (used >= ADVISOR_DAILY_LIMIT) return false;
    if ((await io.write({ day, count: used + 1 })) === "saved") return true;
  }
  throw new Error("The Advisor count was refused.");
}

/** A manager owns one company, and keying by account keeps the count if they recreate it. */
export function advisorUsageIo(uid: string, idToken: string, projectId: string): UsageIo {
  const path = `advisorUsage/${uid}`;
  return {
    read: () => readFirestoreStrict(path, idToken, projectId),
    write: (fields) => writeFirestoreIntegers(path, fields, idToken, projectId),
    now: Date.now,
  };
}
