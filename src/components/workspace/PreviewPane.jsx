import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, ClipboardCheck, Copy, ExternalLink, Info, Loader2, Maximize2, RefreshCw, TerminalSquare } from "lucide-react";
import { toast } from "sonner";
import { buildPreviewHtml } from "@/lib/preview";
import { runProjectChecks } from "@/lib/project-checks";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import StackBadge from "@/components/Projects/StackBedge";

function Frame({ html, nonce, loading, setLoading }) {
  return (
    <div className="relative h-full w-full bg-white">
      {loading && (
        <div className="absolute inset-0 z-10 flex items-center justify-center gap-2 bg-background text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="font-mono text-[11px]">Rendering preview…</span>
        </div>
      )}
      <iframe
        key={nonce}
        title="Project preview"
        srcDoc={html}
        onLoad={() => setLoading(false)}
        sandbox="allow-scripts allow-forms allow-modals allow-popups"
        className="h-full w-full border-0"
      />
    </div>
  );
}

export default function PreviewPane({ project, files }) {
  const [nonce, setNonce] = useState(0);
  const [loading, setLoading] = useState(true);
  const [fullscreen, setFullscreen] = useState(false);
  const [checkReport, setCheckReport] = useState(null);
  const checks = checkReport?.projectId === project?.id && checkReport?.files === files
    ? checkReport.result
    : null;
  const html = useMemo(() => buildPreviewHtml(files), [files]);

  const runChecks = () => setCheckReport({ projectId: project?.id, files, result: runProjectChecks(project, files) });

  const refresh = () => {
    setLoading(true);
    setNonce((value) => value + 1);
  };

  const copyInstructions = async () => {
    try {
      await navigator.clipboard.writeText(project?.run_instructions || "");
      toast.success("Run instructions copied");
    } catch {
      toast.error("Could not copy to the clipboard");
    }
  };

  const instructions = (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-md border border-violet/30 bg-violet/5 px-3 py-2.5">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-violet" />
        <p className="text-[12px] leading-5 text-muted-foreground">
          This project runs outside the browser, so it can't be previewed here. Download it or follow the steps below
          on your machine — everything needed is in the generated files.
        </p>
      </div>

      <div className="flex flex-wrap gap-1">
        {(project?.tech_tags ?? []).map((tag, index) => (
          <StackBadge key={tag} label={tag} tone={index % 2 === 0 ? "cyan" : "violet"} />
        ))}
      </div>

      <div>
        <div className="mb-2 flex items-center justify-between">
          <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            <TerminalSquare className="h-3.5 w-3.5" /> run locally
          </p>
          <button
            type="button"
            onClick={copyInstructions}
            className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 font-mono text-[10px] text-muted-foreground hover:text-foreground"
          >
            <Copy className="h-3 w-3" /> copy
          </button>
        </div>
        <pre className="max-h-[46vh] overflow-auto whitespace-pre-wrap rounded-md border border-border bg-card p-3 font-mono text-[11.5px] leading-5 text-foreground scrollbar-slim">
          {project?.run_instructions?.trim() ||
            "No run instructions were generated for this project. Check the README.md file in the explorer."}
        </pre>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-border bg-card/30 px-3 py-1.5">
        <p className="font-mono text-[10.5px] text-muted-foreground">
          {html ? "live browser preview" : "preview unavailable for this stack"}
        </p>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={runChecks}
            className="inline-flex h-6 items-center gap-1 rounded border border-border px-2 font-mono text-[10.5px] text-muted-foreground hover:text-foreground"
          >
            <ClipboardCheck className="h-3 w-3" /> Check project
          </button>
          <button
            type="button"
            onClick={refresh}
            disabled={!html}
            className="inline-flex h-6 items-center gap-1 rounded border border-border px-2 font-mono text-[10.5px] text-muted-foreground hover:text-foreground disabled:opacity-40"
          >
            <RefreshCw className="h-3 w-3" /> Refresh
          </button>
          <button
            type="button"
            onClick={() => setFullscreen(true)}
            disabled={!html}
            className="inline-flex h-6 items-center gap-1 rounded border border-border px-2 font-mono text-[10.5px] text-muted-foreground hover:text-foreground disabled:opacity-40"
          >
            <Maximize2 className="h-3 w-3" /> Full screen
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-3 scrollbar-slim">
        {checks && (
          <section className="mb-3 rounded-md border border-border bg-card p-3" aria-live="polite">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[12px] font-medium text-foreground">
                {checks.passed ? <CheckCircle2 className="h-4 w-4 text-success" /> : <AlertTriangle className="h-4 w-4 text-destructive" />}
                {checks.passed ? "No blocking issues found" : "Project checks found blocking issues"}
              </p>
              <span className="font-mono text-[10px] text-muted-foreground">
                {checks.checkedFiles} files · {checks.errorCount} errors · {checks.warningCount} warnings · {checks.infoCount} notes
              </span>
            </div>
            {checks.issues.length > 0 ? (
              <ul className="mt-2 space-y-1.5">
                {checks.issues.map((issue, index) => (
                  <li key={`${issue.path}-${issue.message}-${index}`} className="flex items-start gap-2 text-[11px] leading-4 text-muted-foreground">
                    {issue.severity === "error"
                      ? <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                      : <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
                    <span>{issue.path ? <><span className="font-mono text-foreground">{issue.path}</span>: </> : null}{issue.message}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-[11px] text-muted-foreground">The basic project structure and local references look good.</p>
            )}
            <p className="mt-2 border-t border-border pt-2 text-[10px] leading-4 text-muted-foreground">
              These are safe static checks. The builder does not execute generated code here; run the project locally to perform framework-specific builds and tests.
            </p>
          </section>
        )}
        {html ? <div className="h-full min-h-[320px] overflow-hidden rounded-md border border-border">
            <Frame html={html} nonce={nonce} loading={loading} setLoading={setLoading} />
          </div> : instructions}
      </div>

      <Dialog open={fullscreen} onOpenChange={setFullscreen}>
        <DialogContent className="max-w-[95vw] p-0">
          <DialogHeader className="flex flex-row items-center justify-between border-b border-border px-4 py-2.5">
            <DialogTitle className="flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
              <ExternalLink className="h-3.5 w-3.5" /> {project?.name} · preview
            </DialogTitle>
          </DialogHeader>
          <div className="h-[80vh] w-full">
            <Frame html={html ?? ""} nonce={`fs-${nonce}`} loading={false} setLoading={() => {}} />
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}