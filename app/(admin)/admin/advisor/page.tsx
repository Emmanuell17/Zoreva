import type { Metadata } from "next";
import { AdminAdvisorPanel } from "@/components/admin/admin-advisor-panel";

export const metadata: Metadata = { title: "Advisor" };

export default function AdminAdvisorPage() {
  return <AdminAdvisorPanel />;
}
