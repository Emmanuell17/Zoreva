import type { Metadata } from "next";
import { EmployeeHoursPanel } from "@/components/employee/employee-hours-panel";

export const metadata: Metadata = { title: "Hours" };

export default function EmployeeHoursPage() {
  return <EmployeeHoursPanel />;
}
