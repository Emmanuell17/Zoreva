"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";
import { RolePicker } from "@/components/auth/role-picker";
import { Notice } from "@/components/ui/notice";
import { joinReturnPath, peekPendingJoinCode } from "@/lib/company";
import { JOIN_PATH, SETUP_PATH } from "@/lib/company/defaults";
import {
  getAuthErrorMessage,
  getStoredRole,
  wasAccountDeleted,
} from "@/lib/firebase/auth";
import type { Role } from "@/types";

export function LoginForm() {
  const searchParams = useSearchParams();
  const { signInWithGoogle, configured, redirectError, clearRedirectError } =
    useAuth();
  const [pendingCode] = useState(peekPendingJoinCode);
  const joinPath = joinReturnPath(searchParams.get("next"), pendingCode);
  const [pickedRole, setRole] = useState<Role>(() => getStoredRole() ?? "ADMIN");
  const role: Role = joinPath ? "EMPLOYEE" : pickedRole;
  const [googleLoading, setGoogleLoading] = useState(false);
  const [deleted] = useState(wasAccountDeleted);
  const [authError, setAuthError] = useState<string | null>(null);

  async function handleGoogleSignIn() {
    setAuthError(null);
    clearRedirectError();

    if (!configured) {
      setAuthError(
        "Firebase is not configured. Add your keys to .env.local and restart the app.",
      );
      return;
    }

    setGoogleLoading(true);
    try {
      const next = searchParams.get("next");
      const roleHome = role === "ADMIN" ? SETUP_PATH : JOIN_PATH;
      const returnTo =
        joinPath ?? (next && next.startsWith("/") ? next : roleHome);
      await signInWithGoogle(role, returnTo);
    } catch (error) {
      setAuthError(getAuthErrorMessage(error));
      setGoogleLoading(false);
    }
  }

  return (
    <div>
      {deleted ? <Notice tone="success">Your account has been deleted.</Notice> : null}
      <div className="text-center">
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
          {joinPath ? "Join your team" : "Log in"}
        </h1>
        <p className="mt-2 text-sm text-muted">
          {joinPath
            ? "Sign in with Google to join as an employee."
            : "Select Manager or Employee, then sign in with Google."}
        </p>
      </div>

      <div className="mt-8 flex flex-col gap-4">
        {joinPath ? null : (
          <RolePicker
            value={role}
            onChange={(nextRole) => {
              setRole(nextRole);
              setAuthError(null);
              clearRedirectError();
            }}
          />
        )}

        <GoogleSignInButton
          loading={googleLoading}
          onClick={handleGoogleSignIn}
        />

        {authError || redirectError ? (
          <p className="text-xs text-danger">{authError ?? redirectError}</p>
        ) : null}
      </div>

      <p className="mt-6 text-center text-sm text-muted">
        {joinPath ? null : (
          <>
            No account?{" "}
            <Link
              href="/register"
              className="text-soft underline-offset-4 hover:text-foreground hover:underline"
            >
              Get started
            </Link>
            {" · "}
          </>
        )}
        <Link
          href="/join"
          className="text-soft underline-offset-4 hover:text-foreground hover:underline"
        >
          {joinPath ? "Check your join code" : "Join with a code"}
        </Link>
      </p>
    </div>
  );
}
