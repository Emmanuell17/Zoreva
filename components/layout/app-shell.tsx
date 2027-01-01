import { LegalLinks } from "@/components/layout/legal-links";
import { MobileNav } from "@/components/layout/mobile-nav";
import { Navbar } from "@/components/layout/navbar";
import { PageContainer } from "@/components/layout/page-container";
import { Sidebar } from "@/components/layout/sidebar";
import { WorkspaceLoadError } from "@/components/layout/workspace-load-error";
import type { NavItem } from "@/lib/navigation";

type AppShellProps = {
  children: React.ReactNode;
  navItems: NavItem[];
  homeHref: string;
  roleLabel: string;
  showNotifications?: boolean;
};

export function AppShell({
  children,
  navItems,
  homeHref,
  roleLabel,
  showNotifications = false,
}: AppShellProps) {
  return (
    <div className="flex min-h-dvh flex-1">
      <Sidebar navItems={navItems} homeHref={homeHref} roleLabel={roleLabel} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Navbar
          navItems={navItems}
          homeHref={homeHref}
          showNotifications={showNotifications}
        />
        <main className="flex flex-1 flex-col pb-[calc(4rem+env(safe-area-inset-bottom))] md:pb-0">
          <PageContainer>
            <WorkspaceLoadError />
            {children}
          </PageContainer>
          <LegalLinks className="mx-auto w-full max-w-6xl px-4 pt-6 pb-8 sm:px-6" />
        </main>
        <MobileNav navItems={navItems} homeHref={homeHref} />
      </div>
    </div>
  );
}
