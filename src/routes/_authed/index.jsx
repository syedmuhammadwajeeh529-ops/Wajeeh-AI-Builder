import { useEffect, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Download, FolderCode, Layers, Loader2, Plus, Sparkles, Wand2 } from "lucide-react";
import { appData } from "@/api/appData";
import { useAuth } from "@/lib/AuthContext";
import HeroBanner from "@/components/dashboard/HeroBanner";
import MetricStrip from "@/components/dashboard/MatricStrip";
import ProviderPanel from "@/components/dashboard/ProviderPanel";
import ProjectCard from "@/components/Projects/ProjectCard";

export const Route = createFileRoute("/_authed/")({
  head: () => ({ meta: [{ title: "Dashboard · builder.wajeehcode.com" }] }),
  component: DashboardPage,
});

function formatResetDateTime(value) {
  if (!value) return "not scheduled";
  return new Intl.DateTimeFormat(undefined, {
    day: "numeric", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit", second: "2-digit",
    timeZoneName: "short",
  }).format(new Date(value));
}

function formatCountdown(value, now) {
  if (!value) return "countdown unavailable";
  const totalSeconds = Math.max(0, Math.floor((new Date(value).getTime() - now) / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${days}d ${hours}h ${minutes}m ${seconds}s`;
}

function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [projects, setProjects] = useState([]);
  const [stats, setStats] = useState({ total: 0, stacks: 0, calls: 0, exports: 0 });
  const [loading, setLoading] = useState(true);
  const [usage, setUsage] = useState(null);
  const [exportUsage, setExportUsage] = useState(null);
  const [clock, setClock] = useState(Date.now());
  const dailyResetAt = usage?.period?.daily_resets_at;
  const monthlyResetAt = usage?.period?.monthly_resets_at;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [page, total, calls] = await Promise.all([
          appData.entities.Project.list({ sort: "-created_date", limit: 8 }),
          appData.entities.Project.count({}),
          appData.entities.GenerationHistory.count({ status: "success" }),
        ]);
        if (cancelled) return;
        const items = Array.isArray(page) ? page : (page.items ?? []);
        setProjects(items);
        setStats({
          total,
          stacks: new Set(items.flatMap((project) => project.tech_tags ?? [])).size,
          calls,
          exports: 0,
        });
      } catch {
        /* the dashboard still renders with zeroed metrics */
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!dailyResetAt || !monthlyResetAt) return undefined;
    const nextReset = Math.min(
      new Date(dailyResetAt).getTime(),
      new Date(monthlyResetAt).getTime(),
    );
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/usage", { credentials: "include" });
        if (response.ok) setUsage(await response.json());
      } catch {
        // The next page load will refresh the balance if this refresh fails.
      }
    }, Math.max(0, nextReset - Date.now() + 250));
    return () => window.clearTimeout(timer);
  }, [dailyResetAt, monthlyResetAt]);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/usage", { credentials: "include" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Usage is unavailable");
        return response.json();
      })
      .then((data) => {
        if (!cancelled) setUsage(data);
      })
      .catch(() => {
        if (!cancelled) setUsage(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/exports", { credentials: "include" })
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (!cancelled) setExportUsage(data); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const firstName = (user?.full_name || "").split(" ")[0];
  const metrics = [
    { label: "Total projects", value: stats.total, hint: "in your workspace", icon: FolderCode },
    { label: "Active stacks", value: stats.stacks, hint: "technologies in use", icon: Layers },
    { label: "AI generation calls", value: stats.calls, hint: "completed generations", icon: Wand2 },
    { label: "Exported ZIPs", value: exportUsage?.used ?? 0, hint: "this month, account-wide", icon: Download },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">Dashboard</p>
          <h1 className="mt-1 text-[22px] font-semibold tracking-tight text-foreground">
            {firstName ? `Welcome back, ${firstName}` : "Welcome back"}
          </h1>
        </div>
        <p className="font-mono text-[11px] text-muted-foreground">v0.1</p>
      </div>

      <HeroBanner />
      <MetricStrip items={metrics} />

      {exportUsage && (
        <section className="rounded-lg border border-border bg-card p-4">
          <h2 className="text-[14px] font-medium text-foreground">Project library and exports</h2>
          <p className="mt-1 text-[12px] text-muted-foreground">
            {usage?.plan?.code === "free" ? `${stats.total} / 25 projects in your library. ` : ""}
            {exportUsage.limit === null ? `${exportUsage.used} exports this month.` : `${exportUsage.remaining} / ${exportUsage.limit} exports remaining this month.`}
          </p>
          <p className="mt-1 text-[10.5px] text-muted-foreground">Exports reset: {formatResetDateTime(exportUsage.resets_at)} · {formatCountdown(exportUsage.resets_at, clock)}</p>
        </section>
      )}

      {usage && (
        <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Plan usage</p>
              <h2 className="mt-1 text-[14px] font-medium text-foreground">{usage.plan?.name || "Current plan"} credits</h2>
            </div>
            <span className="rounded-full border border-border px-2.5 py-1 font-mono text-[10px] text-muted-foreground">
              Monthly reset: {formatResetDateTime(usage.period?.monthly_resets_at)} · {formatCountdown(usage.period?.monthly_resets_at, clock)}
            </span>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <div className="mb-2 flex items-center justify-between gap-2 text-[12px]">
                <span className="text-muted-foreground">Monthly message credits</span>
                <strong className="font-mono font-medium text-foreground">
                  {Number(usage.messages?.remaining ?? 0).toFixed(1)} / {Number(usage.messages?.granted ?? 0).toFixed(1)} left
                </strong>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-[width]"
                  style={{ width: `${usage.messages?.granted ? Math.min(100, (usage.messages.used / usage.messages.granted) * 100) : 0}%` }}
                />
              </div>
              <p className="mt-1.5 text-[10.5px] text-muted-foreground">
                {Number(usage.messages?.used ?? 0).toFixed(1)} credits used this month
              </p>
            </div>
            <div>
              <div className="mb-2 flex items-center justify-between gap-2 text-[12px]">
                <span className="text-muted-foreground">Daily message credits</span>
                <strong className="font-mono font-medium text-foreground">
                  {Number(usage.messages?.remaining_today ?? 0).toFixed(1)} / {Number(usage.messages?.daily_limit ?? 0).toFixed(1)} left
                </strong>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted">
                <div
                  className="h-full rounded-full bg-primary transition-[width]"
                  style={{ width: `${usage.messages?.daily_limit ? Math.min(100, (usage.messages.used_today / usage.messages.daily_limit) * 100) : 0}%` }}
                />
              </div>
              <p className="mt-1.5 text-[10.5px] text-muted-foreground">
                {Number(usage.messages?.used_today ?? 0).toFixed(1)} credits used today
                <span className="block">Daily reset: {formatResetDateTime(usage.period?.daily_resets_at)} · {formatCountdown(usage.period?.daily_resets_at, clock)}</span>
              </p>
            </div>
          </div>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,3fr)]">
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-[15px] font-medium text-foreground">
              <Sparkles className="h-4 w-4 text-primary" />
              Recent projects
            </h2>
            <Link to="/projects" className="font-mono text-[10.5px] text-muted-foreground hover:text-foreground">
              view all
            </Link>
          </div>

          {loading ? (
            <div className="flex items-center justify-center gap-2 rounded-lg border border-border bg-card py-16 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span className="font-mono text-[11.5px]">Loading projects…</span>
            </div>
          ) : projects.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border bg-card/40 p-8 text-center">
              <p className="text-[14px] font-medium text-foreground">No projects yet</p>
              <p className="mx-auto mt-1 max-w-sm text-[12.5px] leading-5 text-muted-foreground">
                Describe an idea, choose the stack you actually want to use, and generate a complete project with files
                you can edit and export.
              </p>
              <button
                type="button"
                onClick={() => navigate({ to: "/new" })}
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[12.5px] font-medium text-primary-foreground"
              >
                <Plus className="h-4 w-4" /> Create your first project
              </button>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {projects.slice(0, 4).map((project) => (
                <ProjectCard
                  key={project.id}
                  project={project}
                  onOpen={() => navigate({ to: "/workspace/$projectId", params: { projectId: project.id } })}
                />
              ))}
            </div>
          )}
        </section>

        <ProviderPanel />
      </div>

      <div className="rounded-lg border border-border bg-card px-4 py-3">
        <p className="text-[12.5px] text-muted-foreground">
          Your stack, your rules. The engine never swaps your language or framework for React.
        </p>
      </div>
    </div>
  );
}