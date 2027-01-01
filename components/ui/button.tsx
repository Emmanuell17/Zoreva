import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
type ButtonSize = "sm" | "md" | "lg";

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
};

const variantClasses: Record<ButtonVariant, string> = {
  primary:
    "bg-foreground text-background hover:bg-night disabled:hover:bg-foreground",
  secondary:
    "border border-border bg-surface text-foreground hover:border-muted hover:bg-raised disabled:hover:bg-surface",
  ghost:
    "bg-transparent text-muted hover:bg-raised hover:text-foreground disabled:hover:bg-transparent",
  danger:
    "bg-danger text-white hover:bg-danger/90 disabled:hover:bg-danger",
};

const sizeClasses: Record<ButtonSize, string> = {
  sm: "h-9 px-3 text-sm",
  md: "h-11 px-4 text-sm",
  lg: "h-12 px-5 text-base",
};

export function Button({
  className,
  variant = "primary",
  size = "md",
  type = "button",
  disabled,
  loading = false,
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-md font-semibold whitespace-nowrap transition-colors",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-night",
        "disabled:cursor-not-allowed disabled:opacity-50",
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    >
      {loading ? (
        <Spinner
          size="sm"
          label="Loading"
          className={
            variant === "primary"
              ? "border-white/40 border-t-white"
              : undefined
          }
        />
      ) : null}
      {children}
    </button>
  );
}
