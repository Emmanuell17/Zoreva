import { NextResponse } from "next/server";
import { firebaseProjectId, readBearerToken, requireManager } from "@/lib/auth/require-manager";
import { ADVISOR_DAILY_LIMIT } from "@/lib/advisor/limits";
import { runWorkforceAnalysis } from "@/lib/advisor/run-analysis";
import type { AdvisorJobPublic } from "@/lib/advisor/types";
import { advisorUsageIo, takeAdvisorUse } from "@/lib/advisor/usage";
import { isGeminiConfigured, publicErrorMessage } from "@/lib/gemini/config";
import { localWorkforceChecks } from "@/lib/workforce/local-checks";
import { isAllowedWorkforceFile, parseWorkforceFile } from "@/lib/workforce/parse";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 120;

export async function POST(request: Request) {
  const access = await requireManager(request);
  if (!access.ok) {
    return NextResponse.json({ error: access.error }, { status: access.status });
  }

  if (!isGeminiConfigured()) {
    console.error("Advisor is off: GEMINI_API_KEY is not set on the server.");
    return NextResponse.json(
      { error: "The Advisor is not available right now. Your shifts and hours are not affected." },
      { status: 503 },
    );
  }

  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Upload a CSV file." }, { status: 400 });
  }

  const invalid = isAllowedWorkforceFile({ name: file.name, size: file.size });
  if (invalid) {
    return NextResponse.json({ error: invalid }, { status: 400 });
  }

  let table;
  try {
    table = parseWorkforceFile(new Uint8Array(await file.arrayBuffer()), file.name);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Could not read that spreadsheet.";
    return NextResponse.json({ error: message }, { status: 400 });
  }

  let allowed = false;
  try {
    const token = readBearerToken(request.headers.get("authorization")) ?? "";
    allowed = await takeAdvisorUse(advisorUsageIo(access.access.uid, token, firebaseProjectId()));
  } catch (error) {
    console.error("Advisor usage could not be counted:", error);
    return NextResponse.json(
      { error: "The Advisor is not available right now. Your shifts and hours are not affected." },
      { status: 503 },
    );
  }
  if (!allowed) {
    return NextResponse.json(
      {
        error: `Your company has used its ${ADVISOR_DAILY_LIMIT} Advisor checks for today. You get more after midnight UTC.`,
      },
      { status: 429 },
    );
  }

  const base = {
    filename: file.name,
    createdAt: new Date().toISOString(),
    localFindings: localWorkforceChecks(table),
  };

  let job: AdvisorJobPublic;
  try {
    const analysis = await runWorkforceAnalysis(table, request.signal);
    job = { ...base, status: "completed", progress: "Done", analysis, error: null };
  } catch (error) {
    console.error("Gemini analysis failed:", error);
    job = {
      ...base,
      status: "failed",
      progress: "Failed",
      analysis: null,
      error: publicErrorMessage(error),
    };
  }

  return NextResponse.json({ job });
}
