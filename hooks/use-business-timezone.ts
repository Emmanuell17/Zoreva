"use client";

import { useCompany } from "@/hooks/use-company";
import { DEFAULT_BUSINESS_TIMEZONE } from "@/lib/time/zoned";

/** Whether a shift has finished depends on the company's clock, not the viewer's. */
export function useBusinessTimeZone(): string {
  return useCompany()?.timezone || DEFAULT_BUSINESS_TIMEZONE;
}
