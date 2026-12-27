import { uniqueJoinCode } from "@/lib/company/persistence";
import { JOIN_CODE_TTL_MS } from "@/lib/security/policy";
import { detectedTimeZone } from "@/lib/time/zoned";
import type { Company, CompanySetupInput } from "@/types";

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

export function buildCompanyWorkspace(
  ownerId: string,
  input: CompanySetupInput,
): Company {
  const now = new Date().toISOString();
  const id = `co_${Date.now()}`;
  const joinCode = uniqueJoinCode();

  const shiftTemplates = input.shiftTemplates.map((template, index) => ({
    id: `${id}_tpl_${index + 1}`,
    name: template.name.trim(),
    startTime: template.startTime,
    endTime: template.endTime,
    slots: template.slots,
    area: template.area?.trim() || null,
    positions: template.positions.map((position) => position.trim()).filter(Boolean),
  }));

  return clone({
    id,
    ownerId,
    joinCode,
    joinCodeExpiresAt: new Date(Date.parse(now) + JOIN_CODE_TTL_MS).toISOString(),
    companyName: input.companyName.trim(),
    managerName: input.managerName.trim(),
    email: input.email.trim(),
    employeeCount: input.employeeCount,
    shiftTemplates,
    // People appear here when they join with the team code.
    employees: [],
    shifts: [],
    signups: [],
    hours: [],
    setupCompletedAt: now,
    timezone: detectedTimeZone(),
    venueType: input.venueType,
  });
}
