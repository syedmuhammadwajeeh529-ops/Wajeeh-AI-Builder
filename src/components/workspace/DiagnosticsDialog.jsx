import { useEffect, useState } from "react";
import { Activity, AlertCircle, AlertTriangle, FileCode2, Info, Loader2, RefreshCw } from "lucide-react";
import { runProjectDiagnostics } from "@/api/diagnostics";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const SEVERITY = {
  error: { icon: AlertCircle, label: "Error", className: "border-destructive/30 bg-destructive/5 text-destructive" },
  warning: { icon: AlertTriangle, label: "Warning", className: "border-amber-500/30 bg-amber-500/5 text-amber-600 dark:text-amber-400" },
  info: { icon: Info, label: "Info", className: "border-border bg-secondary/50 text-muted-foreground" },
};

export default function DiagnosticsDialog({ project, open, onOpenChange, onOpenFile }) {
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) {
      setError("");
      return;
    }
    setResult(null);
    setError("");
  }, [open, project?.id]);

  const run = async () => {
    if (!project?.id || busy) return;
    setBusy(true);
    setError("");
    try {
      setResult(await runProjectDiagnostics(project.id));
    } catch (err) {
      setError(err?.message || "Could not run project diagnostics.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => { if (!busy) onOpenChange(value); }}>
      <DialogContent className="max-h-[85vh] overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[15px]">
            <Activity className="h-4 w-4 text-primary" /> Project diagnostics
          </DialogTitle>
          <DialogDescription className="text-[12px]">
            Static checks for file paths, JSON, JavaScript and plain TypeScript syntax, local imports, and project setup. Generated code is never executed.
          </DialogDescription>
        </DialogHeader>

        {error && <p role="alert" className="rounded border border-destructive/30 bg-destructive/5 p-2 text-[12px] text-destructive">{error}</p>}

        {!result ? (
          <div className="space-y-3">
            <p className="text-[12px] text-muted-foreground">
              Run a read-only scan of the saved project files. This does not install packages, run scripts, or spend AI message credits.
            </p>
            <button type="button" disabled={busy} onClick={run}
              className="inline-flex h-9 items-center gap-2 rounded bg-primary px-3 text-[12px] font-medium text-primary-foreground disabled:opacity-50">
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Activity className="h-3.5 w-3.5" />}
              {busy ? "Checking project…" : "Run diagnostics"}
            </button>
          </div>
        ) : (
          <div className="min-h-0 space-y-3">
            <div className="grid grid-cols-4 gap-2">
              {[
                { label: "Errors", value: result.summary.errors, className: "text-destructive" },
                { label: "Warnings", value: result.summary.warnings, className: "text-amber-600 dark:text-amber-400" },
                { label: "Info", value: result.summary.info, className: "text-muted-foreground" },
                { label: "Files", value: result.summary.filesAnalyzed, className: "text-foreground" },
              ].map((item) => (
                <div key={item.label} className="rounded border border-border bg-card px-2 py-2">
                  <p className="font-mono text-[9px] uppercase tracking-[0.12em] text-muted-foreground">{item.label}</p>
                  <p className={`mt-0.5 text-[18px] font-semibold tabular-nums ${item.className}`}>{item.value}</p>
                </div>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              <p className="font-mono text-[10px] text-muted-foreground">{result.summary.checksRun} checks · {new Date(result.generatedAt).toLocaleString()}</p>
              <button type="button" disabled={busy} onClick={run}
                className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[10.5px] text-muted-foreground hover:text-foreground disabled:opacity-50">
                {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                Re-run
              </button>
            </div>
            <div className="max-h-[48vh] space-y-2 overflow-y-auto pr-1">
              {result.diagnostics.map((item, index) => {
                const config = SEVERITY[item.severity] || SEVERITY.info;
                const Icon = config.icon;
                const content = (
                  <>
                    <div className="flex min-w-0 items-start gap-2">
                      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <div className="min-w-0 flex-1">
                        <p className="text-[11.5px] font-medium">{item.title}</p>
                        <p className="mt-0.5 break-words text-[10.5px] leading-4 opacity-85">{item.message}</p>
                        {item.filePath && (
                          <p className="mt-1 flex items-center gap-1 font-mono text-[9.5px] opacity-80">
                            <FileCode2 className="h-3 w-3" /> {item.filePath}{item.line ? `:${item.line}` : ""}
                          </p>
                        )}
                      </div>
                    </div>
                  </>
                );
                return item.filePath ? (
                  <button key={`${item.code}-${index}`} type="button"
                    onClick={() => { onOpenFile?.(item.filePath); onOpenChange(false); }}
                    className={`w-full rounded border p-2 text-left transition-colors hover:border-primary/40 ${config.className}`}>
                    {content}
                  </button>
                ) : (
                  <div key={`${item.code}-${index}`} className={`rounded border p-2 ${config.className}`}>
                    {content}
                  </div>
                );
              })}
            </div>
            <p className="text-[10px] text-muted-foreground">Static analysis is a first-pass review, not a successful build or test run. JSX/TSX and external dependencies may require separate tooling.</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
