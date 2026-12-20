import { useMemo, useState } from "react";
import { AlertTriangle, Copy, ExternalLink, Loader2, Maximize2, RefreshCw, TerminalSquare } from "lucide-react";
import { toast } from "sonner";
import { buildPreviewHtml } from "@/lib/preview";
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
  const html = useMemo(() => (project?.previewable ? buildPreviewHtml(files) : null), [files, project?.previewable]);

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
          This project needs a server, build tool, native SDK or desktop runtime that is not available in the static browser preview. Follow the run instructions below to launch it in the correct environment.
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
          {html ? "sandboxed static browser preview" : "preview unavailable for this runtime"}
        </p>
        <div className="flex items-center gap-1">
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