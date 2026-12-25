import { cn } from "@/lib/utils";

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2 text-lg font-extrabold tracking-tight", className)}>
      <svg viewBox="7 7 18 18" aria-hidden className="h-5 w-5">
        <path d="M8 8h16v4L12 20h12v4H8v-4l12-8H8V8z" fill="currentColor" />
      </svg>
      Zoreva
    </span>
  );
}
