import { cn } from "@/lib/utils";

type NoticeProps = {
  tone?: "info" | "success" | "warning" | "error";
  children: React.ReactNode;
  className?: string;
};

const tones = {
  info: "border-border bg-surface text-soft",
  success: "border-ok/25 bg-ok-soft text-ok",
  warning: "border-warn/30 bg-warn-soft text-warn",
  error: "border-danger/30 bg-danger-soft text-danger",
};

export function Notice({ tone = "info", children, className }: NoticeProps) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn("mb-4 rounded-md border px-3.5 py-2.5 text-sm", tones[tone], className)}
    >
      {children}
    </div>
  );
}
