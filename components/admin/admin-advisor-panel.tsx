"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { useAuth } from "@/components/auth/auth-provider";
import { Notice } from "@/components/ui/notice";
import { ADVISOR_DAILY_LIMIT } from "@/lib/advisor/limits";
import type { AdvisorJobPublic } from "@/lib/advisor/types";

const SAMPLE_PATH = "/samples/sample-roster.csv";

type HealthResponse = {
  configured: boolean;
  reachable: boolean;
  error?: string;
};

function isBusyMessage(error: string | null | undefined): boolean {
  return Boolean(error && /busy/i.test(error));
}

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.max(1, Math.round(size / 1024))} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function statusCopy(job: AdvisorJobPublic): { label: string; variant: "success" | "warning" | "pending" | "default" } {
  if (job.status === "completed") return { label: "Complete", variant: "success" };
  if (job.status === "running") return { label: "Running", variant: "pending" };
  if (isBusyMessage(job.error)) return { label: "Gemini busy", variant: "warning" };
  return { label: "Needs another try", variant: "warning" };
}

export function AdminAdvisorPanel() {
  const { user, configured } = useAuth();
  const [file, setFile] = useState<File | null>(null);
  const [job, setJob] = useState<AdvisorJobPublic | null>(null);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const signedIn = Boolean(configured && user);
  const busy = submitting || job?.status === "running";

  useEffect(() => {
    if (!signedIn || !user) return;
    let cancelled = false;
    void user
      .getIdToken()
      .then((token) =>
        fetch("/api/advisor/health", {
          headers: { Authorization: `Bearer ${token}` },
        }),
      )
      .then(async (response) => {
        const body = (await response.json()) as HealthResponse;
        if (!cancelled) setHealth(body);
      })
      .catch(() => {
        if (!cancelled) {
          setHealth({
            configured: false,
            reachable: false,
            error: "Could not reach the Zoreva advisor API.",
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [signedIn, user]);

  function chooseFile(next: File | null) {
    setFile(next);
    setError(null);
  }

  async function trySample() {
    setError(null);
    try {
      const response = await fetch(SAMPLE_PATH);
      if (!response.ok) throw new Error("Sample not found.");
      const sample = new File([await response.blob()], "sample-roster.csv", { type: "text/csv" });
      chooseFile(sample);
      await startAnalysis(sample);
    } catch {
      setError("Could not load the sample. Check your connection and try again.");
    }
  }

  async function startAnalysis(file: File | null) {
    setError(null);
    if (!file) {
      setError("Choose a CSV file first.");
      return;
    }

    abortRef.current?.abort();
    const abort = new AbortController();
    abortRef.current = abort;
    setSubmitting(true);
    setJob(null);
    if (!user) {
      setError("Sign in as a manager to use the advisor.");
      setSubmitting(false);
      return;
    }
    const form = new FormData();
    form.append("file", file);
    try {
      const token = await user.getIdToken();
      setJob({
        status: "running",
        progress: "Gemini is reviewing the file…",
        filename: file.name,
        createdAt: new Date().toISOString(),
        localFindings: null,
        analysis: null,
        error: null,
      });
      const response = await fetch("/api/advisor/analyze", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: form,
        signal: abort.signal,
      });
      const body = (await response.json().catch(() => null)) as
        | { job?: AdvisorJobPublic; error?: string }
        | null;
      if (!response.ok || !body?.job) {
        setJob(null);
        setError(body?.error ?? "Could not start the analysis.");
        return;
      }
      setJob(body.job);
    } catch (caught) {
      const cancelled = caught instanceof Error && caught.name === "AbortError";
      setJob((current) =>
        failIfUnfinished(
          current,
          cancelled
            ? "The analysis was cancelled."
            : "The analysis stopped before it finished.",
        ),
      );
      if (!cancelled) setError("Could not start the analysis.");
    } finally {
      if (abortRef.current === abort) abortRef.current = null;
      setSubmitting(false);
    }
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    void startAnalysis(file);
  }

  function handleCancel() {
    setJob((current) => failIfUnfinished(current, "The analysis was cancelled."));
    setSubmitting(false);
    abortRef.current?.abort();
  }

  const connection = connectionState({ signedIn, health });

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Advisor"
        description="Upload a roster or hours file to find gaps and mistakes. Your schedule is never changed."
        actions={<ConnectionPill state={connection} />}
      />

      <form onSubmit={handleSubmit} className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(16rem,0.8fr)]">
        <div className="flex flex-col gap-3">
          <label
            onDragOver={(event) => {
              event.preventDefault();
              if (!busy) setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragOver(false);
              if (busy) return;
              chooseFile(event.dataTransfer.files?.[0] ?? null);
            }}
            className={`group relative flex min-h-52 flex-1 cursor-pointer flex-col justify-between overflow-hidden rounded-lg border bg-surface p-5 text-left transition-colors ${
              dragOver
                ? "border-foreground/70 bg-raised"
                : "border-border hover:border-muted"
            } ${busy ? "cursor-progress" : ""}`}
          >
            <input
              ref={inputRef}
              type="file"
              name="file"
              accept=".csv,text/csv"
              className="sr-only"
              disabled={busy}
              onChange={(event) => chooseFile(event.target.files?.[0] ?? null)}
            />
            <div>
              <p className="text-sm font-medium text-muted">
                Workforce file
              </p>
              <p className="mt-3 max-w-md text-lg font-medium tracking-tight text-foreground">
                {file ? file.name : "Drop a CSV file"}
              </p>
              <p className="mt-1.5 text-sm text-muted">
                {file
                  ? formatBytes(file.size)
                  : "Up to 500 KB. Save Excel or Google Sheets files as CSV first."}
              </p>
            </div>
            <div className="mt-8 flex items-center justify-between gap-3">
              <span className="text-xs text-muted">
                {dragOver ? "Release to attach" : file ? "Click or drag to replace" : "Click to choose, or drag it here"}
              </span>
              <span className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted">
                CSV
              </span>
            </div>
          </label>
          <Notice tone="warning" className="mb-0">
            <strong>Your file is sent to Google Gemini.</strong> Please don&apos;t upload real staff
            data. Replace names and emails first, or try the sample.{" "}
            <Link href="/privacy" className="font-semibold underline underline-offset-4">
              Privacy
            </Link>
          </Notice>
        </div>

        <Card className="rounded-lg">
          <CardHeader>
            <CardTitle>What happens next</CardTitle>
            <CardDescription>
              Local checks stay in Zoreva. Gemini only writes the advisory report.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <ol className="flex flex-col gap-3 text-sm text-soft">
              <Step n="1" title="Read the sheet" detail="Missing fields, bad rows, and staffing gaps." />
              <Step n="2" title="Ask Gemini" detail="The same file, checked again as advice." />
              <Step n="3" title="Leave the schedule alone" detail="Nothing here books, edits, or deletes a shift." />
            </ol>
            {error ? <p className="text-xs leading-relaxed text-danger">{error}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" size="sm" loading={submitting} disabled={busy || !file}>
                Analyze file
              </Button>
              {busy ? null : (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={!signedIn}
                  onClick={() => void trySample()}
                >
                  Try with sample data
                </Button>
              )}
              {busy ? (
                <Button type="button" size="sm" variant="secondary" onClick={handleCancel}>
                  Stop
                </Button>
              ) : job ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => void startAnalysis(file)}
                  disabled={!file}
                >
                  Run again
                </Button>
              ) : null}
            </div>
            <p className="text-xs text-muted">
              Your company can run {ADVISOR_DAILY_LIMIT} checks a day, samples included.
            </p>
          </CardContent>
        </Card>
      </form>

      {connection.tone === "warn" ? (
        <p
          role="status"
          className="rounded-lg border border-warn/30 bg-warn-soft px-4 py-3 text-sm leading-relaxed text-warn"
        >
          {connection.detail}
        </p>
      ) : null}

      {job ? (
        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-medium text-foreground">{job.filename}</p>
                <p className="mt-1 text-sm text-muted">{job.progress}</p>
              </div>
              <Badge variant={statusCopy(job).variant}>{statusCopy(job).label}</Badge>
            </div>
            {job.error ? (
              <div
                role="status"
                className="rounded-md border border-warn/30 bg-warn-soft px-4 py-3"
              >
                <p className="text-sm font-medium text-warn">
                  {isBusyMessage(job.error)
                    ? "Gemini is busy right now"
                    : "The advisory pass did not finish"}
                </p>
                <p className="mt-1 text-sm leading-relaxed text-warn">{job.error}</p>
              </div>
            ) : null}
          </section>

          <div className="grid gap-4 xl:grid-cols-2">
            {job.localFindings ? (
              <FindingsCard
                title="Zoreva checks"
                description={`Deterministic scan of ${job.localFindings.rowCount} rows.`}
                groups={[
                  { title: "Missing", items: job.localFindings.missingInformation },
                  {
                    title: "Inconsistent",
                    items: job.localFindings.inconsistentRecords.map(
                      (item) => `Row ${item.row}: ${item.issue}`,
                    ),
                  },
                  { title: "Staffing", items: job.localFindings.staffingIssues },
                ]}
              />
            ) : null}

            {job.analysis ? (
              <FindingsCard
                title="Gemini analysis"
                description="Validated advice. It does not change shifts, signups, or hours."
                summary={job.analysis.summary}
                groups={[
                  { title: "Missing", items: job.analysis.missingInformation },
                  {
                    title: "Inconsistent",
                    items: job.analysis.inconsistentRecords.map(
                      (item) => `Row ${item.row}: ${item.issue}`,
                    ),
                  },
                  { title: "Staffing", items: job.analysis.staffingIssues },
                  { title: "Recommendations", items: job.analysis.recommendations },
                ]}
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function connectionState({
  signedIn,
  health,
}: {
  signedIn: boolean;
  health: HealthResponse | null;
}): { label: string; detail: string; tone: "ok" | "wait" | "warn" } {
  if (!signedIn) {
    return {
      label: "Sign in",
      detail: "Sign in as a manager to use the advisor.",
      tone: "warn",
    };
  }
  if (!health) {
    return { label: "Checking", detail: "Checking the advisor connection.", tone: "wait" };
  }
  if (!health.reachable) {
    return {
      label: "Offline",
      detail: health.error ?? "Gemini is not available yet.",
      tone: "warn",
    };
  }
  return { label: "Ready", detail: "The advisor can reach Gemini.", tone: "ok" };
}

function ConnectionPill({
  state,
}: {
  state: { label: string; tone: "ok" | "wait" | "warn" };
}) {
  const dot =
    state.tone === "ok"
      ? "bg-ok"
      : state.tone === "warn"
        ? "bg-warn"
        : "bg-muted";
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1.5 text-xs text-soft">
      <span className={`size-1.5 rounded-full ${dot}`} />
      {state.label}
    </span>
  );
}

function Step({ n, title, detail }: { n: string; title: string; detail: string }) {
  return (
    <li className="flex gap-3">
      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-border text-[10px] text-muted">
        {n}
      </span>
      <span>
        <span className="block text-sm text-foreground">{title}</span>
        <span className="block text-xs leading-relaxed text-muted">{detail}</span>
      </span>
    </li>
  );
}

function FindingsCard({
  title,
  description,
  summary,
  groups,
}: {
  title: string;
  description: string;
  summary?: string;
  groups: Array<{ title: string; items: string[] }>;
}) {
  return (
    <Card className="rounded-lg">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {summary ? <p className="text-sm leading-relaxed text-soft">{summary}</p> : null}
        {groups.map((group) => (
          <FindingList key={group.title} title={group.title} items={group.items} />
        ))}
      </CardContent>
    </Card>
  );
}

function failIfUnfinished(
  current: AdvisorJobPublic | null,
  message: string,
): AdvisorJobPublic | null {
  if (!current || current.status === "completed" || current.status === "failed") return current;
  return {
    ...current,
    status: "failed",
    progress: "Stopped",
    error: current.error ?? message,
  };
}

function FindingList({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm font-medium text-muted">{title}</p>
        <p className="text-[11px] text-muted">{items.length}</p>
      </div>
      {items.length === 0 ? (
        <p className="mt-1.5 text-xs text-muted">None found.</p>
      ) : (
        <ul className="mt-1.5 space-y-1.5">
          {items.map((item) => (
            <li
              key={item}
              className="rounded-lg border border-border/80 bg-background/40 px-3 py-2 text-xs leading-relaxed text-soft"
            >
              {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
