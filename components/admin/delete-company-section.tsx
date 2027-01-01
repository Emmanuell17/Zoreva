"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuth } from "@/components/auth/auth-provider";
import {
  clearDeletionReturn,
  markDeletionReturn,
  returnedToDelete,
} from "@/components/auth/delete-account";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { useCompany } from "@/hooks/use-company";
import { deleteActiveCompany } from "@/lib/company/store";
import { confirmGoogleIdentity, deleteGoogleAccount, getAuthErrorMessage } from "@/lib/firebase/auth";

export function DeleteCompanySection() {
  const router = useRouter();
  const company = useCompany();
  const { user, configured, signOut } = useAuth();
  const [open, setOpen] = useState(returnedToDelete);
  const [withAccount, setWithAccount] = useState(returnedToDelete);
  const [typed, setTyped] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(clearDeletionReturn, []);

  if (!company) return null;
  const companyName = company.companyName;
  const matches = typed.trim() === companyName.trim();

  function close() {
    if (deleting) return;
    setOpen(false);
    setTyped("");
    setWithAccount(false);
    setError(null);
  }

  async function handleDelete() {
    if (!matches) return;
    setDeleting(true);
    setError(null);
    const account = withAccount && configured ? user : null;
    if (account) {
      try {
        markDeletionReturn();
        if ((await confirmGoogleIdentity(account)) === "leaving") return;
        clearDeletionReturn();
      } catch (failure) {
        clearDeletionReturn();
        setError(getAuthErrorMessage(failure));
        setDeleting(false);
        return;
      }
    }
    const result = await deleteActiveCompany({ confirmName: typed, authEmail: user?.email });
    if (!result.ok) {
      setError(result.reason);
      setDeleting(false);
      return;
    }
    if (account) {
      try {
        await deleteGoogleAccount(account);
        router.push("/login");
        return;
      } catch {
        // The company is gone. The setup page, where they land next, can delete the account.
        return;
      }
    }
    if (configured) await signOut();
    router.push("/login");
  }

  return (
    <section className="mt-12">
      <Card className="border-danger/40">
        <CardHeader>
          <CardTitle>Delete company</CardTitle>
          <CardDescription>
            Permanently removes {companyName}, its rota, hours, availability and time off for
            everyone. Your team loses access, and this Google account is free to create or join
            another company.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="danger" size="sm" onClick={() => setOpen(true)}>
            Delete company
          </Button>
        </CardContent>
      </Card>

      <Modal
        open={open}
        onClose={close}
        title={`Delete ${companyName}?`}
        description="This cannot be undone. Every shift, hours record and team link for this company is removed."
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void handleDelete();
          }}
        >
          <Input
            name="confirm-company-name"
            label={`Type ${companyName} to confirm`}
            autoComplete="off"
            value={typed}
            disabled={deleting}
            onChange={(event) => setTyped(event.target.value)}
          />
          {configured ? (
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-night"
                checked={withAccount}
                disabled={deleting}
                onChange={(event) => setWithAccount(event.target.checked)}
              />
              <span>
                Delete my Zoreva account too. Google may ask you to sign in again first.
              </span>
            </label>
          ) : null}
          {error ? (
            <p role="alert" className="text-sm text-danger">
              {error}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" size="sm" disabled={deleting} onClick={close}>
              Keep company
            </Button>
            <Button type="submit" variant="danger" size="sm" loading={deleting} disabled={!matches}>
              Delete company
            </Button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
