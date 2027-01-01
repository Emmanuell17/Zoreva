import type { Metadata } from "next";
import { EmployeeAvailabilityPanel } from "@/components/employee/employee-availability-panel";

export const metadata: Metadata = { title: "Availability" };

export default function EmployeeAvailabilityPage() {
  return <EmployeeAvailabilityPanel />;
}
