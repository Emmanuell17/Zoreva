import {
  GoogleAuthProvider,
  browserPopupRedirectResolver,
  deleteUser,
  getIdTokenResult,
  getRedirectResult,
  reauthenticateWithPopup,
  reauthenticateWithRedirect,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  type User,
} from "firebase/auth";
import { deleteDoc, doc } from "firebase/firestore";
import { getFirebaseAuth } from "@/lib/firebase/config";
import { canUseFirestore, getFirebaseFirestore } from "@/lib/firebase/firestore";
import type { Role } from "@/types";

const ROLE_STORAGE_KEY = "zoreva:role";
const PENDING_ROLE_KEY = "zoreva:pendingRole";
const AUTH_RETURN_KEY = "zoreva:authReturn";
const AWAITING_GOOGLE_KEY = "zoreva:awaitingGoogle";
const GOOGLE_ATTEMPT_KEY = "zoreva:googleAttemptAt";

const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

let redirectResultPromise: Promise<GoogleRedirectResult | null> | null = null;
let awaitingGoogleConsumed: boolean | null = null;
let pageShowBound = false;

function bindGoogleRedirectPageShow() {
  if (pageShowBound || typeof window === "undefined") return;
  pageShowBound = true;
  window.addEventListener("pageshow", (event) => {
    if (!event.persisted) return;
    if (window.localStorage.getItem(AWAITING_GOOGLE_KEY) !== "1") return;
    window.location.reload();
  });
}

bindGoogleRedirectPageShow();

function readyAuth() {
  return getFirebaseAuth();
}

function writeStored(key: string, value: string) {
  window.sessionStorage.setItem(key, value);
  window.localStorage.setItem(key, value);
}

function readStored(key: string): string | null {
  return window.localStorage.getItem(key) ?? window.sessionStorage.getItem(key);
}

function removeStored(key: string) {
  window.sessionStorage.removeItem(key);
  window.localStorage.removeItem(key);
}

export function isIpAddress(hostname: string): boolean {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)) return true;
  return hostname.includes(":");
}

export function prefersRedirectGoogleSignIn(
  userAgent: string,
  maxTouchPoints = 0,
): boolean {
  const ua = userAgent || "";
  const iOS =
    /iPad|iPhone|iPod/.test(ua) ||
    (/Macintosh/.test(ua) && maxTouchPoints > 1);
  if (iOS || /Android/i.test(ua)) return true;
  if (
    /FBAN|FBAV|Instagram|Line\/|TikTok|Snapchat|Twitter|LinkedInApp|WhatsApp|MicroMessenger/i.test(
      ua,
    )
  ) {
    return true;
  }
  // Desktop Safari drops the Google popup. Chrome's user agent also contains "Safari".
  return /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg\/|OPR\/|FxiOS/i.test(ua);
}

export function usesRedirectGoogleSignIn(): boolean {
  if (typeof window === "undefined") return false;
  return prefersRedirectGoogleSignIn(
    navigator.userAgent || "",
    navigator.maxTouchPoints,
  );
}

export function recentGoogleRedirectAttempt(withinMs = 120_000): boolean {
  if (typeof window === "undefined") return false;
  const at = Number(window.localStorage.getItem(GOOGLE_ATTEMPT_KEY) || 0);
  return Number.isFinite(at) && at > 0 && Date.now() - at < withinMs;
}

export function markAwaitingGoogleRedirect() {
  if (typeof window === "undefined") return;
  awaitingGoogleConsumed = null;
  window.localStorage.setItem(AWAITING_GOOGLE_KEY, "1");
  window.localStorage.setItem(GOOGLE_ATTEMPT_KEY, String(Date.now()));
}

export function consumeAwaitingGoogleRedirect(): boolean {
  if (typeof window === "undefined") return false;
  if (awaitingGoogleConsumed !== null) return awaitingGoogleConsumed;
  const pending = window.localStorage.getItem(AWAITING_GOOGLE_KEY) === "1";
  window.localStorage.removeItem(AWAITING_GOOGLE_KEY);
  awaitingGoogleConsumed = pending;
  return pending;
}

export function cancelAwaitingGoogleRedirect() {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(AWAITING_GOOGLE_KEY);
  awaitingGoogleConsumed = false;
}

function assertSupportedSignInHost() {
  const host = window.location.hostname;
  if (!isIpAddress(host)) return;
  const error = new Error("auth/unauthorized-domain") as Error & { code: string };
  error.code = "auth/unauthorized-domain";
  throw error;
}

function storeSignInOptions(options?: { role?: Role; returnTo?: string }) {
  if (typeof window === "undefined") return;

  if (options?.role) {
    writeStored(PENDING_ROLE_KEY, options.role);
  }
  if (options?.returnTo && isAppPath(options.returnTo)) {
    writeStored(AUTH_RETURN_KEY, options.returnTo);
  }
}

export function peekPendingRole(): Role | null {
  if (typeof window === "undefined") return null;
  return parseRole(readStored(PENDING_ROLE_KEY));
}

function applyPendingRole(): Role {
  const pendingRole = readStored(PENDING_ROLE_KEY);
  removeStored(PENDING_ROLE_KEY);
  const role: Role = parseRole(pendingRole) ?? getStoredRole() ?? "EMPLOYEE";
  setStoredRole(role);
  return role;
}

export function isAuthPath(path: string): boolean {
  return path === "/login" || path === "/register" || path.startsWith("/login?");
}

export function isAppPath(path: string): boolean {
  return path.startsWith("/") && !isAuthPath(path) && path !== "/";
}

export function consumeReturnTo(role: Role | null): string {
  if (typeof window === "undefined") return homePathForRole(role);

  const stored = readStored(AUTH_RETURN_KEY);
  removeStored(AUTH_RETURN_KEY);
  if (stored && isAppPath(stored)) return stored;
  return homePathForRole(role);
}

/**
 * Signs in with a popup when possible. Falls back to a full-page redirect
 * if the browser blocks the popup.
 */
export async function startGoogleSignIn(options?: {
  role?: Role;
  returnTo?: string;
}): Promise<GoogleRedirectResult | null> {
  if (typeof window === "undefined") return null;

  accountDeleted = false;
  storeSignInOptions(options);
  const auth = await readyAuth();
  const redirect = usesRedirectGoogleSignIn();

  if (redirect) {
    assertSupportedSignInHost();
    markAwaitingGoogleRedirect();
    try {
      await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
    } catch (error) {
      cancelAwaitingGoogleRedirect();
      throw error;
    }
    return null;
  }

  try {
    const result = await signInWithPopup(
      auth,
      googleProvider,
      browserPopupRedirectResolver,
    );
    const role = applyPendingRole();
    return {
      user: result.user,
      role,
      returnTo: null,
    };
  } catch (error) {
    const code =
      typeof error === "object" && error !== null && "code" in error
        ? String((error as { code?: string }).code)
        : "";

    if (
      code === "auth/popup-closed-by-user" ||
      code === "auth/cancelled-popup-request"
    ) {
      throw error;
    }

    if (
      code === "auth/popup-blocked" ||
      code === "auth/operation-not-supported-in-this-environment"
    ) {
      assertSupportedSignInHost();
      markAwaitingGoogleRedirect();
      try {
        await signInWithRedirect(auth, googleProvider, browserPopupRedirectResolver);
      } catch (redirectError) {
        cancelAwaitingGoogleRedirect();
        throw redirectError;
      }
      return null;
    }

    throw error;
  }
}

export type GoogleRedirectResult = {
  user: User;
  role: Role;
  returnTo: string | null;
};

export async function completeGoogleRedirect(): Promise<GoogleRedirectResult | null> {
  if (!redirectResultPromise) {
    redirectResultPromise = (async () => {
      const auth = await readyAuth();
      const result = await getRedirectResult(auth, browserPopupRedirectResolver);
      if (!result) return null;

      const role = applyPendingRole();
      return {
        user: result.user,
        role,
        returnTo: null,
      };
    })();
  }

  return redirectResultPromise;
}

export async function signOut(): Promise<void> {
  const auth = await readyAuth();
  await firebaseSignOut(auth);
}

/** Google accounts can only be deleted within five minutes of signing in. */
const FRESH_SIGN_IN_SECONDS = 4 * 60;

/**
 * Call before deleting anything, so an account is never left half deleted.
 * On phones this leaves the page. The person comes back to the same address.
 */
export async function confirmGoogleIdentity(user: User): Promise<"confirmed" | "leaving"> {
  const token = await getIdTokenResult(user, true);
  const age = (Date.parse(token.issuedAtTime) - Date.parse(token.authTime)) / 1000;
  if (age < FRESH_SIGN_IN_SECONDS) return "confirmed";
  if (!usesRedirectGoogleSignIn()) {
    await reauthenticateWithPopup(user, googleProvider, browserPopupRedirectResolver);
    return "confirmed";
  }
  assertSupportedSignInHost();
  markAwaitingGoogleRedirect();
  try {
    await reauthenticateWithRedirect(user, googleProvider, browserPopupRedirectResolver);
  } catch (error) {
    cancelAwaitingGoogleRedirect();
    throw error;
  }
  return "leaving";
}

let accountDeleted = false;

export async function deleteGoogleAccount(user: User): Promise<void> {
  if (canUseFirestore()) {
    // Refused when the Advisor was used today, because that would reset its daily limit.
    await deleteDoc(doc(getFirebaseFirestore(), "advisorUsage", user.uid)).catch(() => undefined);
  }
  accountDeleted = true;
  try {
    await deleteUser(user);
  } catch (error) {
    accountDeleted = false;
    throw error;
  }
  clearStoredRole();
}

/** Lets the login page confirm the deletion. Lasts until the next sign-in or reload. */
export function wasAccountDeleted(): boolean {
  return accountDeleted;
}

export function parseRole(value: string | null | undefined): Role | null {
  if (value === "EMPLOYEE" || value === "ADMIN") return value;
  if (value === "MANAGER") return "ADMIN";
  return null;
}

export function getStoredRole(): Role | null {
  if (typeof window === "undefined") return null;
  return parseRole(window.localStorage.getItem(ROLE_STORAGE_KEY));
}

export function setStoredRole(role: Role): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(ROLE_STORAGE_KEY, role);
}

export function clearStoredRole(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(ROLE_STORAGE_KEY);
}

export function homePathForRole(role: Role | null): string {
  return role === "ADMIN" ? "/admin" : "/employee";
}

export function getAuthErrorMessage(error: unknown): string {
  if (typeof error !== "object" || error === null || !("code" in error)) {
    return "Something went wrong. Please try again.";
  }

  const code = String((error as { code?: string }).code);

  switch (code) {
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
      return "Sign-in was cancelled.";
    case "auth/user-mismatch":
      return "That is a different Google account. Choose the one you use for Zoreva.";
    case "auth/popup-blocked":
      return "Pop-up was blocked. Allow pop-ups for this site and try again.";
    case "auth/network-request-failed":
      return "Network error. Check your connection and try again.";
    case "auth/unauthorized-domain": {
      const host =
        typeof window === "undefined" ? "" : window.location.hostname;
      if (isIpAddress(host)) {
        return `Google sign-in can't finish from ${host}. On this computer, open localhost. On a phone, use the https site after that domain is added in Firebase Authentication → Authorized domains.`;
      }
      return "This domain is not authorized in Firebase Auth settings.";
    }
    case "auth/operation-not-allowed":
      return "Google sign-in is not enabled in the Firebase console.";
    default:
      return "Could not sign in with Google. Please try again.";
  }
}
