"use client";

import { useState } from "react";
import { InviteTeam } from "@/components/admin/invite-team";
import { PersonAreas } from "@/components/admin/person-areas";
import { RemoveEmployee } from "@/components/admin/remove-employee";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingState } from "@/components/ui/loading-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useCompany } from "@/hooks/use-company";
import { useInitialLoading } from "@/hooks/use-initial-loading";
import { isJoinedMember } from "@/lib/company/membership";
import { knownAreas, personAreaNames } from "@/lib/shifts/areas";
import { formatDate } from "@/lib/utils";

export function AdminTeamPanel() {
  const loading = useInitialLoading();
  const company = useCompany();

  const [removingId, setRemovingId] = useState<string | null>(null);

  const everyone = company?.employees ?? [];
  const [areasId, setAreasId] = useState<string | null>(null);
  const known = knownAreas(company);
  const editing = everyone.find((person) => person.id === areasId);
  const removing = everyone.find((person) => person.id === removingId);
  const joined = everyone.filter((employee) => isJoinedMember(employee, company?.id ?? "")).length;
  const members = everyone
    .filter((employee) => employee.leftAt || isJoinedMember(employee, company?.id ?? ""))
    .sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );

  return (
    <div>
      <PageHeader
        title="Team"
        description={
          joined > 0
            ? `${joined} ${joined === 1 ? "person has" : "people have"} joined with your team code or invite link.`
            : "People who join with your team code or invite link show up here."
        }
      />

      <InviteTeam />

      {loading ? (
        <LoadingState variant="cards" rows={3} label="Loading team" />
      ) : members.length === 0 ? (
        <div className="rounded-md border border-border bg-surface">
          <EmptyState
            title="No one has joined yet"
            description="Send the invite link to your team. People appear here as soon as they join."
          />
        </div>
      ) : (
        <>
          <ul className="grid gap-3 md:hidden">
            {members.map((member) => (
              <li
                key={member.id}
                className="rounded-md border border-border bg-surface px-4 py-3.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <p className="font-semibold text-foreground">{member.name}</p>
                  <Button size="sm" variant="ghost" onClick={() => setRemovingId(member.id)}>
                    Remove
                  </Button>
                </div>
                {member.leftAt ? null : (
                  <div className="flex items-center justify-between gap-3">
                    <p className="min-w-0 text-sm text-soft">
                      {personAreaNames(member, known) ?? "Any area"}
                    </p>
                    <Button size="sm" variant="ghost" onClick={() => setAreasId(member.id)}>
                      Set areas
                    </Button>
                  </div>
                )}
                {member.email ? (
                  <p className="mt-0.5 truncate text-sm text-muted">{member.email}</p>
                ) : null}
                <p className="mt-1 text-sm text-muted">
                  {member.leftAt
                    ? `Left ${formatDate(member.leftAt)}`
                    : `Joined ${formatDate(member.createdAt)}`}
                </p>
              </li>
            ))}
          </ul>

          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Name</TableHead>
                  <TableHead>Areas</TableHead>
                  <TableHead>Email</TableHead>
                  <TableHead>Joined</TableHead>
                  <TableHead>
                    <span className="sr-only">Actions</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {members.map((member) => (
                  <TableRow key={member.id}>
                    <TableCell className="font-medium text-foreground">
                      {member.name}
                      {member.leftAt ? (
                        <Badge variant="default" className="ml-2">
                          Left {formatDate(member.leftAt)}
                        </Badge>
                      ) : null}
                    </TableCell>
                    <TableCell>
                      {member.leftAt ? "—" : (personAreaNames(member, known) ?? "Any area")}
                    </TableCell>
                    <TableCell>{member.email || "—"}</TableCell>
                    <TableCell>{formatDate(member.createdAt)}</TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {member.leftAt ? null : (
                        <Button size="sm" variant="ghost" onClick={() => setAreasId(member.id)}>
                          Set areas
                          <span className="sr-only"> for {member.name}</span>
                        </Button>
                      )}
                      <Button size="sm" variant="ghost" onClick={() => setRemovingId(member.id)}>
                        Remove
                        <span className="sr-only"> {member.name}</span>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      {editing ? <PersonAreas person={editing} onClose={() => setAreasId(null)} /> : null}
      {removing ? (
        <RemoveEmployee person={removing} onClose={() => setRemovingId(null)} />
      ) : null}
    </div>
  );
}
