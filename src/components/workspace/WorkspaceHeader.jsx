import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Activity, ArrowLeft, Download, FileCode2, GitBranch, Github, Loader2 } from "lucide-react";
import GitHubPushDialog from "@/components/workspace/GitHubPushDialog";
import StackBadge from "@/components/Projects/StackBedge";
import VersionHistoryDialog from "@/components/workspace/VersionHistoryDialog";
import DiagnosticsDialog from "@/components/workspace/DiagnosticsDialog";
import { formatDate } from "@/lib/format";

const STATUS = {
  generated: { label: "generated", cls: "border-success/30 bg-success/10 text-success" },
  generating: { label: "generating", cls: "border-primary/30 bg-primary/10 text-primary" },
  failed: { label: "failed", cls: "border-destructive/40 bg-destructive/10 text-destructive" },
  paused: { label: "paused", cls: "border-amber-500/30 bg-amber-500/5 text-amber-600 dark:text-amber-400" },
  draft: { label: "draft", cls: "border-border bg-secondary text-muted-foreground" },
};

export default function WorkspaceHeader({ project, projectId, onExport, exporting, fileCount, exportUsage, onOpenFile }) {
  const status = STATUS[project?.status] ?? STATUS.draft;
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [githubOpen, setGithubOpen] = useState(false);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-card/40 px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        <Link
          to="/projects"
          aria-label="Back to projects"
          className="grid h-8 w-8 shrink-0 place-items-center rounded border border-border text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate text-[14px] font-medium text-foreground">{project?.name}</h1>
            <span className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] ${status.cls}`}>
              {status.label}
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
            <span className="hidden items-center gap-1 sm:flex">
              <FileCode2 className="h-3 w-3" /> {fileCount} files
            </span>
            <button
              type="button"
              onClick={() => setVersionsOpen(true)}
              className="hidden items-center gap-1 font-mono text-[10px] text-muted-foreground hover:text-foreground sm:flex"
            >
              <GitBranch className="h-3 w-3" /> v{project?.version ?? 0}
            </button>
            <span className="hidden md:inline">{formatDate(project?.created_date)}</span>
          </div>
        </div>
      </div>

      <div className="flex min-w-0 items-center gap-2">
        <div className="hidden flex-wrap gap-1 xl:flex">
          {(project?.tech_tags ?? []).slice(0, 3).map((tag, index) => (
            <StackBadge key={tag} label={tag} tone={index % 2 === 0 ? "cyan" : "violet"} />
          ))}
        </div>
        <button
          type="button"
          onClick={() => setDiagnosticsOpen(true)}
          disabled={!fileCount}
          className="inline-flex h-8 items-center gap-1.5 rounded border border-border px-2.5 text-[12px] text-muted-foreground hover:text-foreground disabled:opacity-50"
        >
          <Activity className="h-3.5 w-3.5" /> Diagnostics
        </button>
        <button
          type="button"
          onClick={() => setGithubOpen(true)}
          disabled={!fileCount}
          className="inline-flex h-8 items-center gap-1.5 rounded border border-border px-2.5 text-[12px] text-muted-foreground hover:text-foreground disabled:opacity-50"
        >
          <Github className="h-3.5 w-3.5" /> GitHub
        </button>
        <button
          type="button"
          onClick={onExport
          disabled={exporting || !fileCount || exportUsage?.remaining === 0}
          className="inline-flex h-8 items-center gap-1.5 rounded bg-primary px-2.5 text-[12px] font-medium text-primary-foreground disabled:opacity-50"
        >
          {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
          Export ZIP
        </button>
        {exportUsage?.limit !== null && exportUsage?.limit !== undefined && (
          <span className="hidden text-[10px] text-muted-foreground sm:inline" aria-live="polite">
            {exportUsage.remaining}/{exportUsage.limit} exports left this month
          </span>
        )}
      </div>

      <VersionHistoryDialog project={project} open={versionsOpen} onOpenChange={setVersionsOpen} />
      <DiagnosticsDialog project={project} open={diagnosticsOpen} onOpenChange={setDiagnosticsOpen} onOpenFile={onOpenFile} />\n      <GitHubPushDialog projectId={projectId} open={githubOpen} onOpenChange={setGithubOpen} />
    </div>
  );
}