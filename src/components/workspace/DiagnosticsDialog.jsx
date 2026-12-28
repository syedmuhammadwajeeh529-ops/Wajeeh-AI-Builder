import { useEffect, useState } from "react";
import { Activity, AlertCircle, AlertTriangle, Check, FileCode2, Info, Loader2, Play, RefreshCw, Sparkles, Square, X } from "lucide-react";
import { applyProjectRepair, getProjectRuntimeLogs, proposeProjectRepairs, runProjectBuildTests, runProjectDiagnostics, startProjectRuntime, stopProjectRuntime } from "@/api/diagnostics";
import { versionRequest } from "@/api/versions";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";

const SEVERITY = {
  error: { icon: AlertCircle, label: "Error", className: "border-destructive/30 bg-destructive/5 text-destructive" },
  warning: { icon: AlertTriangle, label: "Warning", className: "border-amber-500/30 bg-amber-500/5 text-amber-600 dark:text-amber-400" },
  info: { icon: Info, label: "Info", className: "border-border bg-secondary/50 text-muted-foreground" },
};

export default function DiagnosticsDialog({ project, open, onOpenChange, onOpenFile }) {
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [repairProposal, setRepairProposal] = useState(null);
  const [repairBusy, setRepairBusy] = useState(false);
  const [repairError, setRepairError] = useState("");
  const [runnerBusy, setRunnerBusy] = useState(false);
  const [runnerResult, setRunnerResult] = useState(null);
  const [runnerError, setRunnerError] = useState("");
  const [runtimeBusy, setRuntimeBusy] = useState(false);
  const [runtimeResult, setRuntimeResult] = useState(null);
  const [runtimeError, setRuntimeError] = useState("");

  useEffect(() => {
    if (!open) {
      setError("");
      setRepairError("");
      setRepairProposal(null);
      setRunnerResult(null);
      setRunnerError("");
      setRuntimeError("");
      return;
    }
    setResult(null);
    setError("");
    setRepairError("");
    setRepairProposal(null);
    setRunnerResult(null);
    setRunnerError("");
    setRuntimeResult(null);
    setRuntimeError("");
  }, [open, project?.id]);

  useEffect(() => {
    if (!open || !project?.id || !["running", "starting"].includes(runtimeResult?.status)) return undefined;
    const timer = setInterval(() => {
      getProjectRuntimeLogs(project.id)
        .then((next) => setRuntimeResult(next))
        .catch((err) => setRuntimeError(err?.message || "Could not refresh runtime logs."));
    }, 2500);
    return () => clearInterval(timer);
  }, [open, project?.id, runtimeResult?.status]);

  const run = async () => {
    if (!project?.id || busy) return;
    setBusy(true);
    setError("");
    setRepairError("");
    setRepairProposal(null);
    try {
      setResult(await runProjectDiagnostics(project.id));
    } catch (err) {
      setError(err?.message || "Could not run project diagnostics.");
    } finally {
      setBusy(false);
    }
  };

  const runBuildTests = async () => {
    if (!project?.id || runnerBusy) return;
    setRunnerBusy(true);
    setRunnerError("");
    setRunnerResult(null);
    try {
      setRunnerResult(await runProjectBuildTests(project.id));
    } catch (err) {
      setRunnerError(err?.message || "Could not run the isolated project checks.");
      if (err?.logs || err?.stages) {
        setRunnerResult({
          status: "failed",
          logs: err.logs || "",
          errorGroups: err.errorGroups || [],
          stages: err.stages || [],
        });
      }
    } finally {
      setRunnerBusy(false);
    }
  };

  const startRuntime = async () => {
    if (!project?.id || runtimeBusy) return;
    setRuntimeBusy(true);
    setRuntimeError("");
    try {
      const started = await startProjectRuntime(project.id);
      const logs = await getProjectRuntimeLogs(project.id).catch(() => null);
      setRuntimeResult(logs || started);
      toast.success("Project runtime started in an isolated container.");
    } catch (err) {
      setRuntimeError(err?.message || "Could not start the project runtime.");
      if (err?.logs) setRuntimeResult({ status: "failed", logs: err.logs, errorGroups: [] });
    } finally {
      setRuntimeBusy(false);
    }
  };

  const refreshRuntime = async () => {
    if (!project?.id || runtimeBusy) return;
    setRuntimeBusy(true);
    setRuntimeError("");
    try {
      setRuntimeResult(await getProjectRuntimeLogs(project.id));
    } catch (err) {
      setRuntimeError(err?.message || "Could not retrieve runtime logs.");
    } finally {
      setRuntimeBusy(false);
    }
  };

  const stopRuntime = async () => {
    if (!project?.id || runtimeBusy) return;
    setRuntimeBusy(true);
    setRuntimeError("");
    try {
      await stopProjectRuntime(project.id);
      setRuntimeResult((current) => current ? { ...current, status: "stopped" } : { status: "stopped", logs: "", errorGroups: [] });
      toast.success("Project runtime stopped.");
    } catch (err) {
      setRuntimeError(err?.message || "Could not stop the project runtime.");
    } finally {
      setRuntimeBusy(false);
    }
  };

  const suggestRepairs = async () => {
    if (!project?.id || repairBusy) return;
    setRepairBusy(true);
    setRepairError("");
    try {
      setRepairProposal(await proposeProjectRepairs(project.id));
    } catch (err) {
      setRepairError(err?.message || "Could not prepare AI repair suggestions.");
    } finally {
      setRepairBusy(false);
    }
  };

  const applyRepairs = async () => {
    if (!project?.id || !repairProposal || repairBusy) return;
    if (!window.confirm("Apply the reviewed AI changes to this project? Before-and-after version snapshots will be created.")) return;
    setRepairBusy(true);
    setRepairError("");
    try {
      const backup = await versionRequest("snapshot", project.id, undefined, {
        label: "Before AI repair",
        summary: repairProposal.summary,
        source: "ai-repair",
        changedFiles: repairProposal.changes.map((change) => change.path),
      });
      await applyProjectRepair(project.id, repairProposal.proposalId, backup.id);
      toast.success("AI repair applied. Before-and-after version snapshots saved.");
      setRepairProposal(null);
      await run();
    } catch (err) {
      setRepairError(err?.message || "Could not apply the repair proposal.");
    } finally {
      setRepairBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => { if (!busy && !repairBusy && !runnerBusy) onOpenChange(value); }}>
      <DialogContent className="max-h-[85vh] overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[15px]">
            <Activity className="h-4 w-4 text-primary" /> Project diagnostics
          </DialogTitle>
          <DialogDescription className="text-[12px]">
            Static checks are read-only. Optional build and test scripts run separately inside the isolated Docker sandbox below.
          </DialogDescription>
        </DialogHeader>

        {error && <p role="alert" className="rounded border border-destructive/30 bg-destructive/5 p-2 text-[12px] text-destructive">{error}</p>}
        {repairError && <p role="alert" className="rounded border border-destructive/30 bg-destructive/5 p-2 text-[12px] text-destructive">{repairError}</p>}
        <section className="space-y-2 rounded border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[12px] font-medium">Run build and tests</p>
              <p className="mt-0.5 text-[10.5px] text-muted-foreground">Node.js/npm projects with a lockfile. Runs in a resource-limited Docker container, not inside the builder server.</p>
            </div>
            <button type="button" disabled={runnerBusy || busy || repairBusy} onClick={runBuildTests}
              className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded bg-primary px-3 text-[11px] font-medium text-primary-foreground disabled:opacity-50">
              {runnerBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Activity className="h-3.5 w-3.5" />}
              {runnerBusy ? "Running sandbox…" : "Run build & tests"}
            </button>
          </div>
          <p className="text-[9.5px] leading-4 text-muted-foreground">Dependency lifecycle scripts are disabled during installation. Build and test scripts run with network access disabled, with CPU, memory, process, file-size, and time limits. Docker must be available to the API host.</p>
          {runnerError && <p role="alert" className="text-[11px] text-destructive">{runnerError}</p>}
          {runnerResult && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                <span className={runnerResult.status === "passed" ? "rounded border border-emerald-500/30 px-2 py-1 text-emerald-600" : "rounded border border-destructive/30 px-2 py-1 text-destructive"}>{runnerResult.status === "passed" ? "Passed" : "Failed"}</span>
                {(runnerResult.stages || []).map((stage) => <span key={stage.name} className="rounded border px-2 py-1 text-muted-foreground">{stage.name}: {stage.status}</span>)}
              </div>
              {(runnerResult.errorGroups || []).length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] font-semibold">Grouped errors</p>
                  {runnerResult.errorGroups.map((group, index) => <p key={index} className="rounded bg-destructive/5 px-2 py-1 text-[10px] text-destructive">{group.count > 1 ? `${group.count}× ` : ""}{group.message}</p>)}
                </div>
              )}
              <details open className="rounded border border-border">
                <summary className="cursor-pointer px-2 py-1.5 text-[10px] font-medium">Execution logs</summary>
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words border-t border-border bg-secondary/40 p-2 font-mono text-[9px] leading-4">{runnerResult.logs || "No output was returned."}</pre>
              </details>
            </div>
          )}
        </section>

        <section className="space-y-2 rounded border border-border p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-[12px] font-medium">Run application and inspect runtime logs</p>
              <p className="mt-0.5 text-[10.5px] text-muted-foreground">Starts scripts.start (or scripts.dev) in a separate resource-limited Docker container. Runtime networking is disabled after dependency installation.</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" disabled={runtimeBusy || runnerBusy || busy || repairBusy || runtimeResult?.status === "running"} onClick={startRuntime}
                className="inline-flex h-8 items-center gap-1 rounded bg-primary px-2.5 text-[10.5px] font-medium text-primary-foreground disabled:opacity-50">
                {runtimeBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3" />} Start
              </button>
              <button type="button" disabled={runtimeBusy || !runtimeResult || runtimeResult.status === "stopped"} onClick={refreshRuntime}
                className="inline-flex h-8 items-center gap-1 rounded border border-border px-2.5 text-[10.5px] text-foreground disabled:opacity-50">
                <RefreshCw className="h-3 w-3" /> Refresh logs
              </button>
              <button type="button" disabled={runtimeBusy || !runtimeResult || runtimeResult.status === "stopped"} onClick={stopRuntime}
                className="inline-flex h-8 items-center gap-1 rounded border border-border px-2.5 text-[10.5px] text-destructive disabled:opacity-50">
                <Square className="h-3 w-3" /> Stop
              </button>
            </div>
          </div>
          <p className="text-[9.5px] leading-4 text-muted-foreground">Node.js/npm only. Requires package.json, a lockfile, and scripts.start or scripts.dev. The runtime has no published host port and cannot access the network. It is for process diagnostics, not public hosting or preview.</p>
          {runtimeError && <p role="alert" className="text-[11px] text-destructive">{runtimeError}</p>}
          {runtimeResult && (
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-[10px]">
                <span className={runtimeResult.status === "running" || runtimeResult.status === "starting" ? "rounded border border-emerald-500/30 px-2 py-1 text-emerald-600" : "rounded border border-border px-2 py-1 text-muted-foreground"}>Runtime: {runtimeResult.status}</span>
                {runtimeResult.script && <span className="text-muted-foreground">npm run {runtimeResult.script}</span>}
              </div>
              {(runtimeResult.errorGroups || []).length > 0 && (
                <div className="space-y-1">
                  <p className="text-[10px] font-semibold">Grouped runtime errors</p>
                  {runtimeResult.errorGroups.map((group, index) => <p key={index} className="rounded bg-destructive/5 px-2 py-1 text-[10px] text-destructive">{group.count > 1 ? `${group.count}× ` : ""}{group.message}</p>)}
                </div>
              )}
              <details open className="rounded border border-border">
                <summary className="cursor-pointer px-2 py-1.5 text-[10px] font-medium">Application logs</summary>
                <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-words border-t border-border bg-secondary/40 p-2 font-mono text-[9px] leading-4">{runtimeResult.logs || "No runtime output yet. Refresh logs in a moment."}</pre>
              </details>
            </div>
          )}
        </section>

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
              <div className="flex items-center gap-1.5">
                {(result.summary.errors > 0 || result.summary.warnings > 0) && (
                  <button type="button" disabled={repairBusy || busy || Boolean(repairProposal)} onClick={suggestRepairs}
                    className="inline-flex h-7 items-center gap-1 rounded border border-primary/30 bg-primary/5 px-2 text-[10.5px] text-primary hover:bg-primary/10 disabled:opacity-50">
                    {repairBusy && !repairProposal ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}
                    Suggest AI fixes
                  </button>
                )}
                <button type="button" disabled={busy || repairBusy} onClick={run}
                  className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[10.5px] text-muted-foreground hover:text-foreground disabled:opacity-50">
                  {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                  Re-run
                </button>
              </div>
            </div>
            {repairProposal && (
              <section className="space-y-2 rounded border border-primary/30 bg-primary/5 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-[11.5px] font-semibold text-foreground">
                      <Sparkles className="h-3.5 w-3.5 text-primary" /> AI repair proposal
                    </p>
                    <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{repairProposal.summary}</p>
                  </div>
                  <button type="button" disabled={repairBusy} onClick={() => setRepairProposal(null)}
                    className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-50" aria-label="Discard proposal">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="max-h-[34vh] space-y-2 overflow-y-auto">
                  {repairProposal.changes.map((change) => (
                    <details key={change.path} className="rounded border border-border bg-background/70">
                      <summary className="cursor-pointer px-2.5 py-2 font-mono text-[10.5px] text-foreground">{change.path}</summary>
                      {change.reason && <p className="px-2.5 pb-2 text-[10px] text-muted-foreground">{change.reason}</p>}
                      <div className="grid gap-2 border-t border-border p-2 md:grid-cols-2">
                        <div className="min-w-0">
                          <p className="mb-1 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Original</p>
                          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-secondary/60 p-2 font-mono text-[9px] leading-4 text-muted-foreground">{change.originalContent}</pre>
                        </div>
                        <div className="min-w-0">
                          <p className="mb-1 font-mono text-[9px] uppercase tracking-wider text-primary">Proposed</p>
                          <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-primary/5 p-2 font-mono text-[9px] leading-4 text-foreground">{change.proposedContent}</pre>
                        </div>
                      </div>
                    </details>
                  ))}
                </div>
                <p className="text-[9.5px] leading-4 text-muted-foreground">Review each file. Applying creates before-and-after version snapshots and rejects changes if the project files have moved on since this proposal was generated.</p>
                <div className="flex flex-wrap justify-end gap-1.5">
                  <button type="button" disabled={repairBusy} onClick={() => setRepairProposal(null)}
                    className="inline-flex h-8 items-center gap-1 rounded border border-border px-2.5 text-[10.5px] text-muted-foreground hover:text-foreground disabled:opacity-50">
                    <X className="h-3 w-3" /> Discard
                  </button>
                  <button type="button" disabled={repairBusy} onClick={applyRepairs}
                    className="inline-flex h-8 items-center gap-1 rounded bg-primary px-2.5 text-[10.5px] font-medium text-primary-foreground disabled:opacity-50">
                    {repairBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
                    Apply reviewed changes
                  </button>
                </div>
              </section>
            )}
            {repairBusy && !repairProposal && (
              <p className="flex items-center gap-2 rounded border border-primary/20 bg-primary/5 p-2 text-[10.5px] text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" /> Preparing a repair proposal. This uses AI message credits.
              </p>
            )}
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
            <p className="text-[10px] text-muted-foreground">Static analysis is a first-pass review, not a successful build or test run. AI repair suggestions are optional and metered; affected text files that pass built-in secret-file checks are sent to your configured provider, and changes are never applied without your approval.</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
