import { useCallback, useEffect, useState } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { Cpu, FolderCode, LayoutDashboard, LogOut, Plus, Settings } from "lucide-react";
import { useAuth } from "@/lib/AuthContext";
import { cn } from "@/lib/utils";

const NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/projects", label: "Projects", icon: FolderCode },
  { to: "/new", label: "New project", icon: Plus },
  { to: "/settings", label: "Settings", icon: Settings },
];

const MOBILE_NAV = NAV;

function Brand() {
  return (
    <Link to="/" className="group flex min-w-0 items-center gap-2.5">
      <span className="min-w-0 leading-tight">
        <span className="block truncate font-display text-[16px] font-semibold tracking-tight text-foreground">
          builder
        </span>
        <span className="block truncate font-mono text-[9.5px] text-primary">.wajeehcode.com</span>
      </span>
    </Link>
  );
}

export default function AppShell({ children }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { user, logout } = useAuth();
  const [credits, setCredits] = useState(null);
  const loadCredits = useCallback(async () => {
    try {
      const response = await fetch("/api/credits/me", { credentials: "include" });
      if (response.ok) setCredits(await response.json());
    } catch {
      // Credit display is informative; backend enforcement remains authoritative.
    }
  }, []);
  const isActive = (to) => (to === "/" ? pathname === "/" : pathname.startsWith(to));

  useEffect(() => {
    void loadCredits();
    window.addEventListener("wajeeh:credits-updated", loadCredits);
    return () => window.removeEventListener("wajeeh:credits-updated", loadCredits);
  }, [loadCredits, pathname]);

  // Theme lives on the user profile; apply it as soon as the session resolves.
  useEffect(() => {
    const root = document.documentElement;
    if (user?.preferences?.theme === "light") root.classList.remove("dark");
    else root.classList.add("dark");
  }, [user?.preferences?.theme]);

  return (
    <div className="min-h-screen bg-background">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-border bg-sidebar lg:flex">
        <div className="flex h-16 items-center border-b border-border px-5">
          <Brand />
        </div>

        <nav className="flex-1 space-y-1 px-3 py-4">
          <p className="px-2 pb-2 font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">
            Workspace
          </p>
          {NAV.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={cn(
                "flex items-center gap-3 rounded-md px-2.5 py-2 text-[13px] transition-colors",
                isActive(item.to)
                  ? "bg-secondary text-foreground"
                  : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground",
              )}
            >
              <item.icon className={cn("h-4 w-4", isActive(item.to) && "text-primary")} />
              {item.label}
              {isActive(item.to) && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-primary" />}
            </Link>
          ))}
        </nav>

        <div className="space-y-3 border-t border-border p-3">
          <div className="rounded-md border border-border bg-card/60 p-3">
            <div className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
              <Cpu className="h-3.5 w-3.5 text-success" />
              engine online
            </div>
            <p className="mt-1 text-[12px] text-foreground">AI Engine</p>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-full border border-border bg-secondary font-mono text-[11px] text-foreground">
              {(user?.full_name || user?.email || "?").slice(0, 2).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[12px] text-foreground">{user?.full_name || "Developer"}</p>
              <p className="truncate text-[11px] text-muted-foreground">{user?.email}</p>
            </div>
            <button
              type="button"
              onClick={() => logout()}
              aria-label="Sign out"
              className="grid h-8 w-8 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <div className="lg:pl-60">
        <header className="sticky top-0 z-20 border-b border-border bg-background/85 backdrop-blur">
          <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6">
            <div className="flex items-center gap-3">
              <div className="lg:hidden">
                <Brand />
              </div>
              <div className="hidden items-center gap-2 font-mono text-[11px] text-muted-foreground lg:flex">
                <span className="rounded border border-border bg-card px-2 py-1">workspace</span>
                <span>/</span>
                <span className="text-foreground">
                  {pathname === "/" ? "dashboard" : pathname.replace(/^\//, "").split("/")[0]}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {credits && (
                <div className="hidden items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1 font-mono text-[10px] text-muted-foreground sm:flex" title="Remaining AI message credits">
                  {credits.projects && (
                    <>
                      <span className="text-foreground">{credits.projects.remaining}/{credits.projects.limit}</span>
                      <span>projects</span>
                      <span className="text-border">·</span>
                    </>
                  )}
                  <span className="text-foreground">{credits.daily.remaining}/{credits.daily.limit}</span>
                  <span>daily</span>
                  <span className="text-border">·</span>
                  <span className="text-foreground">{credits.monthly.remaining}/{credits.monthly.limit}</span>
                  <span>monthly</span>
                  {credits.integration && (
                    <>
                      <span className="text-border">·</span>
                      <span className="text-foreground">{credits.integration.remaining}/{credits.integration.limit}</span>
                      <span>integrations</span>
                    </>
                  )}
                  {credits.zip_downloads && (
                    <>
                      <span className="text-border">·</span>
                      <span className="text-foreground">{credits.zip_downloads.remaining}/{credits.zip_downloads.limit}</span>
                      <span>ZIP</span>
                    </>
                  )}
                </div>
              )}
              <span className="hidden items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 font-mono text-[11px] text-success sm:flex">
                <span className="h-1.5 w-1.5 rounded-full bg-success" />
                AI Engine · Active
              </span>
              <Link
                to="/settings"
                aria-label="Settings"
                className="grid h-9 w-9 place-items-center rounded-md border border-border text-muted-foreground transition-colors hover:text-foreground"
              >
                <Settings className="h-4 w-4" />
              </Link>
              <Link
                to="/new"
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground transition-opacity hover:opacity-90"
              >
                <Plus className="h-4 w-4" />
                <span className="hidden sm:inline">New Project</span>
              </Link>
            </div>
          </div>
        </header>

        <main
          className={
            pathname.startsWith("/workspace")
              ? "w-full"
              : "mx-auto w-full max-w-[1500px] px-4 pb-28 pt-6 sm:px-6 lg:pb-12"
          }
        >
          {children}
        </main>
      </div>

      <nav
        className={cn(
          "fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 backdrop-blur lg:hidden",
          pathname.startsWith("/workspace") && "hidden",
        )}
      >
        <div className="grid grid-cols-4">
          {MOBILE_NAV.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={cn(
                "flex flex-col items-center gap-1 py-2.5 text-[10px] transition-colors",
                isActive(item.to) ? "text-primary" : "text-muted-foreground",
              )}
            >
              <item.icon className="h-5 w-5" />
              {item.label}
            </Link>
          ))}
        </div>
      </nav>
    </div>
  );
}