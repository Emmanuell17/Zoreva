import Link from "next/link";
import { CONTACT_EMAIL } from "@/lib/site";
import { cn } from "@/lib/utils";

const link = "underline-offset-4 hover:text-foreground hover:underline";

export function LegalLinks({ className }: { className?: string }) {
  return (
    <nav aria-label="Privacy, terms and contact" className={cn("flex flex-wrap gap-x-5 gap-y-2 text-sm text-muted", className)}>
      <Link href="/privacy" className={link}>
        Privacy
      </Link>
      <Link href="/terms" className={link}>
        Terms
      </Link>
      <a href={`mailto:${CONTACT_EMAIL}`} className={link}>
        {CONTACT_EMAIL}
      </a>
    </nav>
  );
}
