import type { Metadata } from "next";
import Link from "next/link";
import { CONTACT_EMAIL, LEGAL_UPDATED, OPERATOR_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "Terms",
  description: "The short terms for using Zoreva.",
};

export default function TermsPage() {
  return (
    <>
      <h1>Terms</h1>
      <p>Last updated {LEGAL_UPDATED}</p>
      <p>
        Zoreva is run by {OPERATOR_NAME}. By using it, you agree to these terms. The{" "}
        <Link href="/privacy">privacy page</Link> explains how your data is handled.
      </p>

      <h2>Using Zoreva</h2>
      <ul>
        <li>Use your own Google account, and keep it secure.</li>
        <li>Only join a team you work for, and only send hours you worked.</li>
        <li>Don&apos;t try to break in, overload the service or reach another company&apos;s data.</li>
      </ul>

      <h2>If you manage a team</h2>
      <ul>
        <li>You are responsible for what you add about your staff, and for having the right to add it.</li>
        <li>
          Check rotas, hours and pay yourself. Zoreva does not check employment law, rest breaks or
          wages.
        </li>
        <li>Download any hours you have to keep before you remove someone or delete your company.</li>
      </ul>

      <h2>The Advisor</h2>
      <p>
        The Advisor uses AI and can be wrong. Treat its report as suggestions. Don&apos;t upload real
        staff data. There is a daily limit for each company.
      </p>

      <h2>The service</h2>
      <p>
        Zoreva is provided as it is. It may change, have faults or be unavailable, so keep your own
        copy of anything important. We may close accounts that break these terms. Nothing here limits
        rights you have by law.
      </p>

      <h2>Stopping</h2>
      <p>You can stop using Zoreva and delete your account at any time.</p>

      <h2>Contact</h2>
      <p>
        Questions or problems: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
      </p>
    </>
  );
}
