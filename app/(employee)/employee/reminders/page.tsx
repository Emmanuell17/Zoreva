import type { Metadata } from "next";
import { NotificationsPanel } from "@/components/notifications/notifications-panel";

export const metadata: Metadata = { title: "Reminders" };

export default function EmployeeRemindersPage() {
  return <NotificationsPanel />;
}
