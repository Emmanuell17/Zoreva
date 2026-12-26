import type { Metadata } from "next";
import { Wordmark } from "@/components/ui/wordmark";
import { DeleteAccount } from "@/components/auth/delete-account";
import { RequireAuth } from "@/components/auth/require-auth";

export const metadata: Metadata = { robots: { index: false } };

export default function SetupLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <RequireAuth allowedRole="ADMIN">
      <div className="flex min-h-full flex-1 flex-col items-center justify-start px-4 py-10 sm:justify-center sm:px-6 sm:py-12">
        <Wordmark />
        <div className="mt-8 w-full max-w-3xl sm:mt-10">
          {children}
          <DeleteAccount />
        </div>
      </div>
    </RequireAuth>
  );
}
