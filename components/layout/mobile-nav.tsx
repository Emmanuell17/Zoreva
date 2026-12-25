"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { isNavItemActive, type NavItem } from "@/lib/navigation";
import { cn } from "@/lib/utils";

type MobileNavProps = {
  navItems: NavItem[];
  homeHref: string;
};

/** Sits at the bottom of the screen, where a thumb can reach it. */
export function MobileNav({ navItems, homeHref }: MobileNavProps) {
  const pathname = usePathname();

  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface pb-[env(safe-area-inset-bottom)] md:hidden"
      aria-label="Main"
    >
      <div className="grid auto-cols-fr grid-flow-col">
        {navItems.map((item) => {
          const isActive = isNavItemActive(pathname, item.href, homeHref);
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "relative flex min-h-14 items-center justify-center px-0.5 text-center text-xs font-medium",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-night focus-visible:ring-inset",
                isActive ? "font-bold text-foreground" : "text-muted",
              )}
            >
              {isActive ? (
                <span aria-hidden className="absolute inset-x-3 top-0 h-1 rounded-b bg-night" />
              ) : null}
              {item.shortLabel ?? item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
