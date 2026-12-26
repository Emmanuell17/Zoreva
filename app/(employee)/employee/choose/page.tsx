import type { Metadata } from "next";
import { EmployeeChoosePanel } from "@/components/employee/employee-choose-panel";

export const metadata: Metadata = { title: "Open shifts" };

export default function EmployeeChoosePage() {
  return <EmployeeChoosePanel />;
}
