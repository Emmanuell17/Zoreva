import type { Metadata } from "next";
import { AdminHistoryPanel } from "@/components/admin/admin-history-panel";

export const metadata: Metadata = { title: "History" };

export default function AdminHistoryPage() {
  return <AdminHistoryPanel />;
}
