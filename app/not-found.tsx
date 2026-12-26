import type { Metadata } from "next";
import Link from "next/link";
import { Wordmark } from "@/components/ui/wordmark";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-16">
      <Wordmark />
      <h1 className="mt-10 text-3xl font-extrabold tracking-tight">This page does not exist</h1>
      <p className="mt-2 text-muted">The link may be old, or the address may have a typo.</p>
      <div className="mt-6">
        <Link
          href="/"
          className="inline-flex h-11 items-center rounded-md bg-foreground px-4 text-sm font-semibold text-white hover:bg-night"
        >
          Go to the start page
        </Link>
      </div>
    </main>
  );
}
