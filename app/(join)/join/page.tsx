import type { Metadata } from "next";
import { JoinCompanyForm } from "@/components/join/join-company-form";

export const metadata: Metadata = { title: "Join your team" };

export default function JoinPage() {
  return <JoinCompanyForm />;
}
