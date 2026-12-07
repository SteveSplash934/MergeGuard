"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  Activity,
  FileWarning,
  FolderGit2,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Settings,
  Sun,
  User,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { cn } from "@/lib/utils";

const MAIN_NAV_ITEMS = [
  { href: "/", label: "Overview", icon: LayoutDashboard },
  { href: "/repositories", label: "Repositories", icon: FolderGit2 },
  { href: "/reports", label: "Reports", icon: FileWarning },
  { href: "/activity", label: "Activity", icon: Activity },
];

export function AppShell({
  userEmail,
  userName,
  children,
}: {
  userEmail: string;
  userName: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [dark, setDark] = useState(false);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem("mg_theme");
    const isDark =
      savedTheme === "dark" ||
      (!savedTheme && window.matchMedia("(prefers-color-scheme: dark)").matches);
    setDark(isDark);
    document.documentElement.classList.toggle("dark", isDark);

    const savedCollapsed = window.localStorage.getItem("mg_sidebar_collapsed");
    if (savedCollapsed === "true") {
      setCollapsed(true);
    }
  }, []);

  function toggleTheme() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle("dark", next);
    window.localStorage.setItem("mg_theme", next ? "dark" : "light");
  }

  function toggleCollapsed() {
    const next = !collapsed;
    setCollapsed(next);
    window.localStorage.setItem("mg_sidebar_collapsed", String(next));
  }

  async function handleSignOut() {
    await authClient.signOut();
    router.push("/sign-in");
    router.refresh();
  }

  const isSettingsActive = pathname.startsWith("/settings");

  function renderSidebarContent(isMobile = false) {
    const isMini = collapsed && !isMobile;

    return (
      <div className="flex h-full flex-col bg-sidebar text-sidebar-foreground">
        {/* Top brand + collapse button */}
        <div
          className={cn(
            "flex h-14 items-center border-b border-sidebar-border px-3",
            isMini ? "justify-center" : "justify-between"
          )}
        >
          <Link
            href="/"
            onClick={() => isMobile && setMobileMenuOpen(false)}
            className="flex items-center gap-2.5 font-semibold text-sidebar-foreground min-w-0"
            title="MergeGuard"
          >
            <Image
              src="/mergeguard-icon.jpg"
              alt="MergeGuard"
              width={28}
              height={28}
              className="rounded-lg object-cover shrink-0 shadow-2xs"
            />
            {!isMini && <span className="truncate">MergeGuard</span>}
          </Link>

          {!isMobile ? (
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleCollapsed}
              aria-label={isMini ? "Expand sidebar" : "Collapse sidebar"}
              title={isMini ? "Expand sidebar" : "Collapse sidebar"}
              className={cn("h-8 w-8 shrink-0", isMini && "hidden")}
            >
              <PanelLeftClose className="h-4 w-4" />
            </Button>
          ) : (
            <Button
              variant="ghost"
              size="icon"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close menu"
              className="h-8 w-8 shrink-0"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>

        {isMini && (
          <div className="flex justify-center pt-2">
            <Button
              variant="ghost"
              size="icon"
              onClick={toggleCollapsed}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="h-8 w-8"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </Button>
          </div>
        )}

        {/* Primary navigation */}
        <nav className="flex-1 space-y-1 p-2.5 overflow-y-auto">
          {MAIN_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/" ? pathname === "/" : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={item.label}
                onClick={() => isMobile && setMobileMenuOpen(false)}
                className={cn(
                  "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                  isMini && "justify-center px-2",
                  active
                    ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-2xs"
                    : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {!isMini && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Bottom LHS: Settings, Theme Toggle, User & Sign Out */}
        <div className="mt-auto border-t border-sidebar-border p-2.5 space-y-1.5">
          <Link
            href="/settings"
            title="Account Settings"
            onClick={() => isMobile && setMobileMenuOpen(false)}
            className={cn(
              "flex items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium transition-colors",
              isMini && "justify-center px-2",
              isSettingsActive
                ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-2xs"
                : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
            )}
          >
            <Settings className="h-4 w-4 shrink-0" />
            {!isMini && <span className="truncate">Account Settings</span>}
          </Link>

          <button
            type="button"
            onClick={toggleTheme}
            title={dark ? "Switch to light mode" : "Switch to dark mode"}
            className={cn(
              "flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-sm font-medium text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors",
              isMini && "justify-center px-2"
            )}
          >
            {dark ? (
              <Sun className="h-4 w-4 shrink-0" />
            ) : (
              <Moon className="h-4 w-4 shrink-0" />
            )}
            {!isMini && (
              <span className="truncate">{dark ? "Light Mode" : "Dark Mode"}</span>
            )}
          </button>

          {/* User row */}
          <div
            className={cn(
              "flex items-center gap-2.5 rounded-md border border-sidebar-border bg-card/60 px-2.5 py-2",
              isMini && "justify-center px-1.5"
            )}
            title={`${userName} (${userEmail})`}
          >
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-sidebar-primary/15 text-sidebar-primary">
              <User className="h-4 w-4" />
            </div>
            {!isMini && (
              <div className="min-w-0 flex-1">
                <div className="truncate text-xs font-medium text-sidebar-foreground">
                  {userName}
                </div>
                <div className="truncate text-[11px] text-muted-foreground">
                  {userEmail}
                </div>
              </div>
            )}
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={handleSignOut}
            title="Sign out"
            className={cn("w-full", isMini ? "px-0 justify-center" : "justify-start")}
          >
            <LogOut className="h-3.5 w-3.5 shrink-0" />
            {!isMini && <span>Sign out</span>}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-background text-foreground">
      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-sidebar px-4 md:hidden">
        <Link href="/" className="flex items-center gap-2 font-semibold text-foreground">
          <Image
            src="/mergeguard-icon.jpg"
            alt="MergeGuard"
            width={28}
            height={28}
            className="rounded-lg object-cover shrink-0"
          />
          <span>MergeGuard</span>
        </Link>
        <Button
          variant="outline"
          size="icon"
          aria-label={mobileMenuOpen ? "Close navigation" : "Open navigation"}
          onClick={() => setMobileMenuOpen((v) => !v)}
        >
          {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
        </Button>
      </header>

      {/* Mobile slide-over drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-50 w-72 max-w-[85vw] border-r border-sidebar-border shadow-xl">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Desktop LHS collapsible sidebar */}
      <aside
        className={cn(
          "hidden md:flex md:flex-col md:sticky md:top-0 md:h-screen shrink-0 border-r border-sidebar-border transition-[width] duration-200",
          collapsed ? "w-16" : "w-64"
        )}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Main content */}
      <main className="flex-1 min-w-0">
        <div className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 sm:py-6">
          {children}
        </div>
      </main>
    </div>
  );
}
