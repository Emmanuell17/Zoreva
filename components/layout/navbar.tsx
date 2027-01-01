"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Wordmark } from "@/components/ui/wordmark";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { NotificationDropdown } from "@/components/notifications/notification-dropdown";
import { getPageTitle, type NavItem } from "@/lib/navigation";

type NavbarProps = {
  navItems: NavItem[];
  homeHref?: string;
  showNotifications?: boolean;
};

export function Navbar({
  navItems,
  homeHref = "/",
  showNotifications = false,
}: NavbarProps) {
  const pathname = usePathname();
  const title = getPageTitle(pathname, navItems);

  return (
    <header className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b border-border bg-surface px-4 pt-[env(safe-area-inset-top)] sm:px-6 md:border-b-0 md:bg-transparent">
      <div className="flex min-w-0 items-center gap-3">
        <Link
          href={homeHref}
          className="shrink-0 rounded-md md:hidden"
        >
          <Wordmark />
        </Link>
        <h1 className="sr-only">{title}</h1>
      </div>
      <div className="flex items-center gap-1">
        {showNotifications ? <NotificationDropdown /> : null}
        <SignOutButton className="md:hidden" />
      </div>
    </header>
  );
}
