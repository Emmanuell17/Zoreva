import type { Metadata } from "next";
import { AdminHoursPanel } from "@/components/admin/admin-hours-panel";

export const metadata: Metadata = { title: "Hours" };

export default function AdminHoursPage() {
  return <AdminHoursPanel />;
}
