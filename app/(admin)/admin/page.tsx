import type { Metadata } from "next";
import { AdminShiftsPanel } from "@/components/admin/admin-shifts-panel";

export const metadata: Metadata = { title: "Shifts" };

export default function AdminHomePage() {
  return <AdminShiftsPanel />;
}
