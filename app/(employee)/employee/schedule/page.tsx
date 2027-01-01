import type { Metadata } from "next";
import { EmployeeSchedulePanel } from "@/components/employee/employee-schedule-panel";

export const metadata: Metadata = { title: "My shifts" };

export default function EmployeeSchedulePage() {
  return <EmployeeSchedulePanel />;
}
