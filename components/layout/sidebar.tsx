"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wordmark } from "@/components/ui/wordmark";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { useAuth } from "@/components/auth/auth-provider";
import { useCompany } from "@/hooks/use-company";
import { isNavItemActive, type NavItem } from "@/lib/navigation";

type SidebarProps = {
  navItems: NavItem[];
  homeHref: string;
  roleLabel: string;
};

export function Sidebar({ navItems, homeHref, roleLabel }: SidebarProps) {
  const pathname = usePathname();
  const { user } = useAuth();
  const company = useCompany();

  return (
    <aside className="hidden w-48 shrink-0 flex-col border-r border-border sticky top-0 h-dvh bg-surface md:flex lg:w-56">
      <div className="flex h-14 items-center border-b border-border px-4 lg:px-5">
        <Link
          href={homeHref}
          className="rounded-md"
        >
          <Wordmark />
        </Link>
      </div>
      <nav className="flex flex-1 flex-col gap-1 p-2.5 lg:p-3" aria-label="Main">
        {navItems.map((item) => {
          const isActive = isNavItemActive(pathname, item.href, homeHref);

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={
                isActive
                  ? "rounded-md bg-foreground px-3 py-2.5 text-sm font-semibold text-white"
                  : "rounded-md px-3 py-2.5 text-sm text-muted transition-colors hover:bg-raised hover:text-foreground"
              }
            >
              {item.label}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-border p-4">
        <p className="text-xs font-medium text-muted">
          {company?.companyName ?? roleLabel}
        </p>
        {user?.email || company?.email ? (
          <p className="mt-0.5 truncate text-xs text-muted">
            {company?.managerName ?? user?.email}
          </p>
        ) : (
          <p className="mt-0.5 text-xs text-muted">Shift coordination</p>
        )}
        <SignOutButton className="mt-3 w-full justify-start px-0 text-muted hover:bg-transparent hover:text-foreground" />
      </div>
    </aside>
  );
}
