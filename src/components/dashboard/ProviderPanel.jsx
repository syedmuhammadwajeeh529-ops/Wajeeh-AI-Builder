import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Activity, Cpu, Settings2 } from "lucide-react";
import { dataClient } from "@/api/dataClient";
import { getProvider } from "@/lib/ai/providers";

const PRESETS = [
  ["HTML", "CSS", "JS"],
  ["Python", "FastAPI", "PostgreSQL"],
  ["React", "Node.js", "Express"],
  ["Flutter", "Dart", "Firebase"],
];

export default function ProviderPanel() {
  const [config, setConfig] = useState(null);

  useEffect(() => {
    let cancelled = false;
    dataClient.entities.AIProviderConfig.list({ limit: 20 })
      .then((page) => {
        if (cancelled) return;
        const items = Array.isArray(page) ? page : (page.items ?? []);
        setConfig(items.find((item) => item.is_default) ?? items.find((item) => item.provider_key === "base44") ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const provider = getProvider(config?.provider_key);
  const status = config?.status ?? "active";

  return (
    <aside className="space-y-3">
      <div className="rounded-lg border border-border bg-card">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-[13px] font-medium text-foreground">AI Provider Architecture</h2>
          <Link to="/settings" aria-label="Configure providers" className="text-muted-foreground hover:text-foreground">
            <Settings2 className="h-4 w-4" />
          </Link>
        </div>

        <div className="space-y-3 p-4">
          <div className="flex items-center justify-between rounded-md border border-success/30 bg-success/5 px-3 py-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <Cpu className="h-4 w-4 shrink-0 text-success" />
              <div className="min-w-0">
                <p className="truncate text-[12.5px] text-foreground">{provider.name}</p>
                <p className="truncate font-mono text-[10px] text-muted-foreground">
                  {provider.category} · {config?.model || "automatic"}
                </p>
              </div>
            </div>
            <span className="shrink-0 rounded border border-success/30 bg-success/10 px-1.5 py-0.5 font-mono text-[10px] text-success">
              {status}
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-2 font-mono text-[10.5px]">
            <div className="rounded border border-border px-2 py-1.5">
              <dt className="text-muted-foreground">latency</dt>
              <dd className="text-foreground">{config?.latency_ms ? `${config.latency_ms} ms` : "—"}</dd>
            </div>
            <div className="rounded border border-border px-2 py-1.5">
              <dt className="text-muted-foreground">routing</dt>
              <dd className="text-foreground">single layer</dd>
            </div>
          </dl>

          <div className="rounded-md border border-border px-3 py-2.5">
            <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
              <Activity className="h-3 w-3" /> architecture
            </p>
            <p className="mt-1.5 text-[11.5px] leading-5 text-muted-foreground">
              Every AI call passes through one provider layer. External, open-source and local endpoints can be added
              without touching the app.
            </p>
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-border bg-card p-4">
        <h2 className="text-[13px] font-medium text-foreground">Quick stack presets</h2>
        <div className="mt-3 space-y-1.5">
          {PRESETS.map((preset) => (
            <Link
              key={preset.join("-")}
              to="/new"
              className="flex items-center justify-between rounded-md border border-border px-2.5 py-2 font-mono text-[10.5px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            >
              <span>{preset.join(" · ")}</span>
              <span className="text-primary">+</span>
            </Link>
          ))}
        </div>
      </div>
    </aside>
  );
}