import type { Metadata } from "next";
import { CompanySetupForm } from "@/components/setup/company-setup-form";

export const metadata: Metadata = { title: "Set up your company" };

export default function SetupPage() {
  return <CompanySetupForm />;
}
