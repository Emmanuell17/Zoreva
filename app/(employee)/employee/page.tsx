import type { Metadata } from "next";
import { EmployeeDashboard } from "@/components/employee/employee-dashboard";

export const metadata: Metadata = { title: "Home" };

export default function EmployeeDashboardPage() {
  return <EmployeeDashboard />;
}
