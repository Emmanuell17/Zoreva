import type { Company, Shift, User } from "@/types";

/** Setup creates `${companyId}_emp_N` placeholders; real joins use `${companyId}_${uid}`. */
export function isJoinedMember(employee: User, companyId: string): boolean {
  if (employee.role !== "EMPLOYEE" || employee.leftAt) return false;
  if (employee.authUid) return true;
  const prefix = `${companyId}_emp_`;
  return !(employee.id.startsWith(prefix) && /^\d+$/.test(employee.id.slice(prefix.length)));
}

/** Real joins use `${companyId}_${uid}`, so the account behind an employee can be read back. */
export function accountIdForEmployee(employeeId: string, companyId: string): string | null {
  const prefix = `${companyId}_`;
  if (!companyId || !employeeId.startsWith(prefix)) return null;
  const uid = employeeId.slice(prefix.length);
  return uid && !/^emp_\d+$/.test(uid) ? uid : null;
}

/** Drafts and older rotas can still name someone who has left. */
export function withoutDeparted(shifts: Shift[], employees: User[]): Shift[] {
  const gone = new Set(employees.filter((person) => person.leftAt).map((person) => person.id));
  if (gone.size === 0) return shifts;
  return shifts.map((shift) =>
    (shift.assigneeIds ?? []).some((id) => gone.has(id))
      ? { ...shift, assigneeIds: (shift.assigneeIds ?? []).filter((id) => !gone.has(id)) }
      : shift,
  );
}

export function attachAuthEmployee(
  company: Company,
  profile: { userId: string; name: string; email: string },
): { company: Company; employee: User } {
  const email = profile.email.trim().toLowerCase();
  const existing =
    company.employees.find((employee) => employee.authUid === profile.userId) ??
    (email
      ? company.employees.find(
          (employee) => employee.email.trim().toLowerCase() === email,
        )
      : undefined);

  if (existing) {
    const employee: User = {
      ...existing,
      name: profile.name.trim() || existing.name,
      email: profile.email.trim() || existing.email,
      role: "EMPLOYEE",
      companyId: company.id,
      authUid: profile.userId,
    };

    return {
      company: {
        ...company,
        employees: company.employees.map((item) =>
          item.id === employee.id ? employee : item,
        ),
      },
      employee,
    };
  }

  const employee: User = {
    id: `${company.id}_${profile.userId}`,
    name: profile.name.trim() || "Employee",
    email: profile.email.trim(),
    role: "EMPLOYEE",
    companyId: company.id,
    authUid: profile.userId,
    createdAt: new Date().toISOString(),
  };

  const employees = [...company.employees, employee];

  return {
    company: {
      ...company,
      employees,
      employeeCount: Math.max(company.employeeCount, employees.length),
    },
    employee,
  };
}
