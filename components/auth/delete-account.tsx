"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { forgetOwnCompany, leaveOwnCompany } from "@/lib/company/store";
import { confirmGoogleIdentity, deleteGoogleAccount, getAuthErrorMessage } from "@/lib/firebase/auth";

const RETURN_PARAM = "delete-account";

/** Phones leave the page to sign in again. This brings the person back to the same dialog. */
export function markDeletionReturn() {
  const url = new URL(window.location.href);
  url.searchParams.set(RETURN_PARAM, "1");
  window.history.replaceState(window.history.state, "", url);
}

export function clearDeletionReturn() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has(RETURN_PARAM)) return;
  url.searchParams.delete(RETURN_PARAM);
  window.history.replaceState(window.history.state, "", url);
}

/** Only read this in parts that render after sign-in, where the address is known. */
export function returnedToDelete(): boolean {
  return (
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).has(RETURN_PARAM)
  );
}

type DeleteAccountProps = {
  /** Set when the person is on a team, so the dialog can say what happens there. */
  companyName?: string;
};

export function DeleteAccount({ companyName }: DeleteAccountProps) {
  const router = useRouter();
  const { user, configured } = useAuth();
  const [open, setOpen] = useState(returnedToDelete);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(clearDeletionReturn, []);

  if (!configured || !user) return null;
  const account = user;

  async function handleDelete() {
    setDeleting(true);
    setError(null);
    try {
      markDeletionReturn();
      if ((await confirmGoogleIdentity(account)) === "leaving") return;
      clearDeletionReturn();
      const left = await leaveOwnCompany(account.uid);
      if (!left.ok) {
        setError(left.reason);
        setDeleting(false);
        return;
      }
      await deleteGoogleAccount(account);
      forgetOwnCompany(account.uid);
      router.push("/login");
    } catch (failure) {
      clearDeletionReturn();
      setError(getAuthErrorMessage(failure));
      setDeleting(false);
    }
  }

  return (
    <div className="mt-2 text-center">
      <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(true)}>
        Delete my account
      </Button>
      <Modal
        open={open}
        onClose={() => {
          if (!deleting) setOpen(false);
        }}
        title="Delete your account?"
        description={
          companyName
            ? `You come off your upcoming shifts at ${companyName}, and your availability, time off and email are erased. Your name and the hours you already sent stay with your manager for payroll until they remove you. This cannot be undone.`
            : "Your Zoreva account is erased. This cannot be undone."
        }
      >
        <p className="mb-4 text-left text-sm text-muted">
          Google may ask you to sign in again first. Your Google account itself is not affected.
        </p>
        {error ? (
          <p role="alert" className="mb-4 text-left text-sm text-danger">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" disabled={deleting} onClick={() => setOpen(false)}>
            Keep it
          </Button>
          <Button type="button" variant="danger" loading={deleting} onClick={() => void handleDelete()}>
            Delete account
          </Button>
        </div>
      </Modal>
    </div>
  );
}
