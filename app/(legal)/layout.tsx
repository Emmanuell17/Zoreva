import Link from "next/link";
import { LegalLinks } from "@/components/layout/legal-links";
import { Wordmark } from "@/components/ui/wordmark";

export default function LegalLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 py-8 sm:px-6 sm:py-12">
      <Link href="/" className="self-start rounded-md">
        <Wordmark />
      </Link>
      <main className="mt-10 flex-1 leading-relaxed text-soft [&_a]:font-medium [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-4 [&_h1]:text-4xl [&_h1]:font-extrabold [&_h1]:tracking-tight [&_h1]:text-foreground [&_h2]:mt-10 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:tracking-tight [&_h2]:text-foreground [&_li]:mt-2 [&_p]:mt-3 [&_strong]:text-foreground [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:pl-5">
        {children}
      </main>
      <LegalLinks className="mt-14 border-t border-border pt-6" />
    </div>
  );
}
