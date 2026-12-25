export type NavItem = {
  href: string;
  label: string;
  /** Used in the bottom bar on phones. */
  shortLabel?: string;
};

export const employeeNav: NavItem[] = [
  { href: "/employee", label: "Home" },
  { href: "/employee/choose", label: "Open shifts", shortLabel: "Open" },
  { href: "/employee/schedule", label: "My shifts", shortLabel: "Mine" },
  { href: "/employee/availability", label: "Availability", shortLabel: "Available" },
  { href: "/employee/hours", label: "Hours" },
];

export const adminNav: NavItem[] = [
  { href: "/admin", label: "Shifts" },
  { href: "/admin/team", label: "Team" },
  { href: "/admin/availability", label: "Availability", shortLabel: "Time off" },
  { href: "/admin/hours", label: "Hours" },
  { href: "/admin/history", label: "History" },
  { href: "/admin/advisor", label: "Advisor" },
];

export function isNavItemActive(
  pathname: string,
  href: string,
  homeHref: string,
): boolean {
  if (href === homeHref) {
    return pathname === homeHref;
  }
  return pathname.startsWith(href);
}

export function getPageTitle(
  pathname: string,
  navItems: NavItem[],
  fallback = "Zoreva",
): string {
  const exact = navItems.find((item) => item.href === pathname);
  if (exact) return exact.label;
  if (pathname.startsWith("/employee/reminders")) return "Reminders";
  if (pathname.startsWith("/setup")) return "Setup";
  const nested = navItems.find(
    (item) => item.href !== pathname && pathname.startsWith(item.href),
  );
  return nested?.label ?? fallback;
}
