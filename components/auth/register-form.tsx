"use client";

import Link from "next/link";
import { useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { GoogleSignInButton } from "@/components/auth/google-sign-in-button";
import { clearPendingJoinCode } from "@/lib/company";
import { SETUP_PATH } from "@/lib/company/defaults";
import { getAuthErrorMessage } from "@/lib/firebase/auth";

export function RegisterForm() {
  const { signInWithGoogle, configured, redirectError, clearRedirectError } =
    useAuth();
  const [googleLoading, setGoogleLoading] = useState(false);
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

    // Starting a company replaces an earlier, unfinished join.
    clearPendingJoinCode();
    setGoogleLoading(true);
    try {
      await signInWithGoogle("ADMIN", SETUP_PATH);
    } catch (error) {
      setAuthError(getAuthErrorMessage(error));
      setGoogleLoading(false);
    }
  }

  return (
    <div>
      <div className="text-center">
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground">
          Create your company
        </h1>
        <p className="mt-2 text-sm text-muted">
          Sign in with Google, then name your company and set up shifts.
        </p>
      </div>

      <div className="mt-8 flex flex-col gap-4">
        <GoogleSignInButton
          loading={googleLoading}
          label="Continue with Google"
          onClick={handleGoogleSignIn}
        />

        {authError || redirectError ? (
          <p className="text-xs text-danger">{authError ?? redirectError}</p>
        ) : null}
      </div>

      <p className="mt-6 text-center text-sm text-muted">
        Already have an account?{" "}
        <Link
          href="/login"
          className="text-soft underline-offset-4 hover:text-foreground hover:underline"
        >
          Log in
        </Link>
        {" · "}
        <Link
          href="/join"
          className="text-soft underline-offset-4 hover:text-foreground hover:underline"
        >
          Join a team
        </Link>
      </p>
    </div>
  );
}
