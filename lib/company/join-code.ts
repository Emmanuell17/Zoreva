const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function generateJoinCode(length = 10): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }

  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join("");
}

export function normalizeJoinCode(value: string): string {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function formatJoinCode(value: string): string {
  const code = normalizeJoinCode(value);
  if (code.length === 10) return `${code.slice(0, 5)}-${code.slice(5)}`;
  if (code.length === 6) return `${code.slice(0, 3)}-${code.slice(3)}`;
  return code;
}

export function joinPathForCode(value: string): string {
  return `/join/${normalizeJoinCode(value)}`;
}

export function isJoinPath(path: string | null | undefined): boolean {
  if (!path) return false;
  return path === "/join" || path.startsWith("/join/");
}

export function joinCodeFromPath(path: string | null | undefined): string {
  if (!path) return "";
  const match = path.match(/^\/join\/([^/?#]+)/);
  return match ? normalizeJoinCode(decodeURIComponent(match[1])) : "";
}

/**
 * Where to go after signing in, when the person is joining with a code. Null for anyone else.
 * A join code only ever makes someone an employee, so these people are not asked for a role.
 */
export function joinReturnPath(next: string | null | undefined, pendingCode: string): string | null {
  if (next && next.startsWith("/join/")) return next;
  if (pendingCode) return joinPathForCode(pendingCode);
  return isJoinPath(next) ? "/join" : null;
}

const PENDING_JOIN_KEY = "zoreva:pendingJoinCode";

export function storePendingJoinCode(value: string) {
  if (typeof window === "undefined") return;
  const code = normalizeJoinCode(value);
  if (!code) return;
  window.localStorage.setItem(PENDING_JOIN_KEY, code);
}

export function peekPendingJoinCode(): string {
  if (typeof window === "undefined") return "";
  return normalizeJoinCode(window.localStorage.getItem(PENDING_JOIN_KEY) ?? "");
}

export function clearPendingJoinCode() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(PENDING_JOIN_KEY);
}
