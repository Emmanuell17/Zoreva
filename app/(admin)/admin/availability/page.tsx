import type { Metadata } from "next";
import { AdminAvailabilityPanel } from "@/components/admin/admin-availability-panel";

export const metadata: Metadata = { title: "Availability" };

export default function AdminAvailabilityPage() {
  return <AdminAvailabilityPanel />;
}
