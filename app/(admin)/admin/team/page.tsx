import type { Metadata } from "next";
import { AdminTeamPanel } from "@/components/admin/admin-team-panel";
import { DeleteCompanySection } from "@/components/admin/delete-company-section";

export const metadata: Metadata = { title: "Team" };

export default function AdminTeamPage() {
  return (
    <>
      <AdminTeamPanel />
      <DeleteCompanySection />
    </>
  );
}
