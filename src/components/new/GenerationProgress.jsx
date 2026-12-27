import { AlertTriangle, Loader2 } from "lucide-react";

export default function GenerationProgress({ progress, error, estimate, onCancel, canceling = false }) {
  const percent = progress?.percent ?? 0;

  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="flex items-center justify-between">
        <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin text-primary" /> generating
        </p>
        <span className="font-mono text-[11px] text-primary">{percent}%</span>
      </div>

      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
        <div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${percent}%` }} />
      </div>

      <p className="mt-2.5 text-[12px] leading-5 text-foreground">{progress?.message ?? "Starting the engine…"}</p>

      {estimate && (
        <div className="mt-3 rounded border border-border bg-background/60 px-2.5 py-2">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">estimated usage</p>
          <p className="mt-1 text-[11px] text-foreground">
            {estimate.estimatedTotalTokens?.toLocaleString?.() ?? "—"} tokens · {estimate.estimatedMessageCredits == null ? "credits unavailable" : `${estimate.estimatedMessageCredits.toFixed(1)} credits`}
          </p>
          <p className="text-[10px] text-muted-foreground">
            {estimate.estimatedCostUsd == null ? "Provider cost unavailable" : `Approx. ${estimate.estimatedCostUsd.toFixed(4)} provider cost`} · actual usage may vary.
          </p>
        </div>
      )}

      {progress?.plan && (
        <div className="mt-3 max-h-44 overflow-auto rounded border border-border bg-background/60 p-2 font-mono text-[10.5px] leading-5 text-muted-foreground scrollbar-slim">
          <p className="mb-1 text-[10px] uppercase tracking-[0.14em] text-muted-foreground/70">planned files</p>
          {progress.plan.files.map((file) => (
            <div key={file.path} className="truncate">
              {file.path}
            </div>
          ))}
        </div>
      )}

      {error && (
        <div className="mt-3 flex items-start gap-2 rounded border border-destructive/40 bg-destructive/10 p-2">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
          <p className="text-[11.5px] leading-5 text-destructive">{error}</p>
        </div>
      )}

      {onCancel && (
        <button
          type="button"
          onClick={onCancel}
          disabled={canceling}
          className="mt-3 rounded border border-border px-3 py-1.5 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-50"
        >
          {canceling ? "Pausing generation…" : "Pause generation"}
        </button>
      )}
    </div>
  );
}