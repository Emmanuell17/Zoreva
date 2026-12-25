import { cn } from "@/lib/utils";

type BadgeVariant =
  | "default"
  | "pending"
  | "confirmed"
  | "cancelled"
  | "success"
  | "warning";

type BadgeProps = React.HTMLAttributes<HTMLSpanElement> & {
  variant?: BadgeVariant;
};

const variantClasses: Record<BadgeVariant, string> = {
  default: "border-border bg-raised text-soft",
  pending: "border-warn/30 bg-warn-soft text-warn",
  confirmed: "border-ok/25 bg-ok-soft text-ok",
  cancelled: "border-border bg-raised text-muted",
  success: "border-ok/25 bg-ok-soft text-ok",
  warning: "border-warn/30 bg-warn-soft text-warn",
};

export function Badge({
  className,
  variant = "default",
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded border px-2 py-0.5 text-xs font-medium whitespace-nowrap",
        variantClasses[variant],
        className,
      )}
      {...props}
    />
  );
}
