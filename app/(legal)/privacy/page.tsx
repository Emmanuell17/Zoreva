import type { Metadata } from "next";
import { CONTACT_EMAIL, LEGAL_UPDATED, OPERATOR_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What Zoreva stores, why, who processes it and how to get it deleted.",
};

const email = <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>;

export default function PrivacyPage() {
  return (
    <>
      <h1>Privacy</h1>
      <p>Last updated {LEGAL_UPDATED}</p>
      <p>
        Zoreva is a rota and hours app run by {OPERATOR_NAME}. This page says what it stores, why,
        who else handles it and how to get it deleted. For anything about your data, email {email}.
      </p>
      <p>
        If you joined a team, your manager&apos;s company decides what goes on its rota and how your
        hours are used. You can ask them or us about your data.
      </p>

      <h2>What we store and why</h2>
      <ul>
        <li>
          <strong>Your sign-in.</strong> Google gives us your name, email address, profile picture
          link and an account ID. We use them to sign you in and show who you are to your team.
        </li>
        <li>
          <strong>Your company, if you are a manager.</strong> Its name, type of venue, team size,
          time zone, usual shifts and team code, with your name and email. We need these to run your
          workspace.
        </li>
        <li>
          <strong>Your place on a team.</strong> Your name, email, the areas you work in, and when
          you joined or left. Your manager sees your email. Other people on the team do not.
        </li>
        <li>
          <strong>Shifts.</strong> Which shifts you picked or were given, and whether you confirmed.
          Your manager and team can see these, so everyone knows who is working.
        </li>
        <li>
          <strong>Hours.</strong> The times you worked, your notes, and any correction by your
          manager. Only you and your manager can see these. They are used for payroll.
        </li>
        <li>
          <strong>Availability and time off.</strong> When you can work, the dates you ask for, and
          any note or reason you add. Only you and your manager can see these. Please don&apos;t
          write health details or anything else sensitive in a note.
        </li>
        <li>
          <strong>Advisor use.</strong> How many Advisor checks a manager ran that day, to keep to
          the daily limit.
        </li>
      </ul>
      <p>
        Your browser also keeps a copy of your sign-in and your team&apos;s rota, so pages open
        quickly. We don&apos;t show adverts, use analytics or tracking tools, or sell your data.
      </p>

      <h2>The Advisor and uploaded files</h2>
      <p>
        When a manager uploads a file to the Advisor, its contents and file name are sent to Google
        Gemini to write the report. Zoreva does not save the file or the report. Google may keep what
        it receives and may use it to improve its products, so please don&apos;t upload real staff
        data. Replace names and emails first, or use the sample.
      </p>

      <h2>Who processes it</h2>
      <ul>
        <li>
          <strong>Google</strong> provides sign-in (Firebase Authentication), the database (Cloud
          Firestore) and the Advisor (Gemini).{" "}
          <a href="https://policies.google.com/privacy">Google&apos;s privacy policy</a>
        </li>
        <li>
          <strong>Vercel</strong> hosts the website and handles technical details of each visit,
          such as your IP address. <a href="https://vercel.com/legal/privacy-policy">Vercel&apos;s privacy policy</a>
        </li>
      </ul>
      <p>These companies may process data outside your country, including in the United States.</p>

      <h2>How long we keep it</h2>
      <p>
        Shifts and hours leave the app&apos;s screens about 35 days after the shift. The records
        behind them, and everything else above, stay in the database until they are deleted in one of
        the ways below.
      </p>

      <h2>How to get it deleted</h2>
      <ul>
        <li>
          <strong>If you work on a team,</strong> choose <strong>Delete my account</strong> at the
          bottom of your home page. You leave the team and come off your upcoming shifts. Your
          sign-in, email, availability and time off are erased. Your name, past shifts and the hours
          you sent stay with your manager for payroll until they remove you.
        </li>
        <li>
          <strong>If you are a manager,</strong> open <strong>Team</strong>. You can remove one
          person, which erases their records, or delete the whole company and your own account.
        </li>
        <li>
          <strong>If you can&apos;t sign in, or want something else deleted,</strong> email {email}{" "}
          from the address you use for Zoreva. We may need to check with your manager about hours
          they have to keep.
        </li>
      </ul>
      <p>
        If you ran the Advisor on the day you delete your account, that day&apos;s count and your
        old account ID stay behind. Email us and we will delete them too.
      </p>

      <h2>Your rights</h2>
      <p>
        Depending on where you live, you may have the right to see, correct, delete, move or object
        to the use of your data, and to complain to your local data protection authority. To use any
        of these, email {email}.
      </p>

      <h2>Changes</h2>
      <p>If this page changes, we will update the date at the top.</p>
    </>
  );
}
