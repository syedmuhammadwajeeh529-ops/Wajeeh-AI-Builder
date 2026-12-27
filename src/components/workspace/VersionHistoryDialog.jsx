import { useEffect, useState } from "react";
import { GitBranch, Loader2, GitCompareArrows } from "lucide-react";
import { toast } from "sonner";
import { appData } from "@/api/appData";
import { versionRequest } from "@/api/versions";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDateTime } from "@/lib/format";

function diffLines(before, after) {
  const left = String(before ?? "").split("\n");
  const right = String(after ?? "").split("\n");
  if (left.length * right.length > 250000) {
    return [
      ...left.map((value) => ({ type: "removed", value })),
      ...right.map((value) => ({ type: "added", value })),
    ];
  }
  const rows = Array.from({ length: left.length + 1 }, () => new Uint32Array(right.length + 1));
  for (let i = left.length - 1; i >= 0; i -= 1) {
    for (let j = right.length - 1; j >= 0; j -= 1) {
      rows[i][j] = left[i] === right[j] ? rows[i + 1][j + 1] + 1 : Math.max(rows[i + 1][j], rows[i][j + 1]);
    }
  }
  const result = [];
  let i = 0;
  let j = 0;
  while (i < left.length || j < right.length) {
    if (i < left.length && j < right.length && left[i] === right[j]) {
      result.push({ type: "same", value: left[i] }); i += 1; j += 1;
    } else if (j < right.length && (i === left.length || rows[i][j + 1] >= rows[i + 1][j])) {
      result.push({ type: "added", value: right[j] }); j += 1;
    } else {
      result.push({ type: "removed", value: left[i] }); i += 1;
    }
  }
  return result;
}

export default function VersionHistoryDialog({ project, open, onOpenChange }) {
  const [versions, setVersions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const [selectedPath, setSelectedPath] = useState("");
  const [compareVersionId, setCompareVersionId] = useState("");
  const [comparison, setComparison] = useState(null);

  useEffect(() => {
    if (!open || !project?.id) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    setPreview(null);
    setComparison(null);
    setCompareVersionId("");
    appData.entities.ProjectVersion.filter({ project_id: project.id }, { sort: "-version_number", limit: 100 })
      .then((page) => {
        if (!cancelled) setVersions(Array.isArray(page) ? page : (page.items ?? []));
      })
      .catch((err) => {
        if (!cancelled) setError(err.message || "Could not load version history");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [open, project?.id]);

  const showPreview = async (version) => {
    setBusy(true);
    setError("");
    try {
      const result = await versionRequest("preview", project.id, version.id);
      setPreview({ version, files: result.files.filter((file) => file.kind !== "folder") });
      setSelectedPath(result.files.find((file) => file.kind !== "folder")?.path || "");
    } catch (err) {
      setError(err.message);
    } finally { setBusy(false); }
  };

  const compare = async () => {
    if (!preview || !compareVersionId) return;
    setBusy(true);
    setError("");
    try {
      const result = await versionRequest("compare", project.id, preview.version.id, undefined, compareVersionId);
      const primary = new Map(result.files.filter((file) => file.kind !== "folder").map((file) => [file.path, file]));
      const secondary = new Map(result.compareFiles.filter((file) => file.kind !== "folder").map((file) => [file.path, file]));
      const paths = [...new Set([...primary.keys(), ...secondary.keys()])].sort();
      const files = paths.map((path) => {
        const before = secondary.get(path);
        const after = primary.get(path);
        const status = !before ? "added" : !after ? "deleted" : before.content === after.content ? "unchanged" : "modified";
        return { path, before, after, status };
      });
      setComparison({ files, baseVersion: versions.find((version) => version.id === compareVersionId) });
      setSelectedPath(files.find((file) => file.status !== "unchanged")?.path || files[0]?.path || "");
    } catch (err) {
      setError(err.message || "Could not compare versions");
    } finally { setBusy(false); }
  };

  const restore = async () => {
    if (!preview || !window.confirm("Restore these files? Unsaved editor changes will be lost. A backup of the saved files will be created first.")) return;
    setBusy(true);
    setError("");
    try {
      await versionRequest("restore", project.id, preview.version.id);
      toast.success("Version restored. Previous saved files were backed up.");
      window.location.reload();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => { if (!busy) onOpenChange(value); }}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[15px]">
            <GitBranch className="h-4 w-4 text-primary" /> Version history
          </DialogTitle>
          <DialogDescription className="text-[12px]">
            Preview saved file snapshots or restore one. Older history entries may not have a snapshot.
          </DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {comparison ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium">v{comparison.baseVersion?.version_number ?? "?"} → v{preview.version.version_number}</p>
              <button type="button" disabled={busy} onClick={() => setComparison(null)} className="rounded border px-2 py-1 text-xs">Back to preview</button>
            </div>
            <div className="flex flex-wrap gap-2 text-[11px]">
              {["added", "modified", "deleted", "unchanged"].map((status) => (
                <span key={status} className="rounded border px-2 py-1">{status}: {comparison.files.filter((file) => file.status === status).length}</span>
              ))}
            </div>
            <select aria-label="Changed file" className="w-full rounded border bg-background p-2 text-sm" value={selectedPath} onChange={(event) => setSelectedPath(event.target.value)}>
              {comparison.files.map((file) => <option key={file.path} value={file.path}>{file.status.toUpperCase()} · {file.path}</option>)}
            </select>
            {(() => {
              const file = comparison.files.find((item) => item.path === selectedPath);
              if (!file) return <p className="text-sm text-muted-foreground">No files in these snapshots.</p>;
              const before = file.before?.content;
              const after = file.after?.content;
              if ((before != null && typeof before !== "string") || (after != null && typeof after !== "string") || String(before ?? "").includes("\0") || String(after ?? "").includes("\0")) {
                return <p className="rounded border p-3 text-xs text-muted-foreground">This file appears to be binary or non-text. Status: {file.status}.</p>;
              }
              return (
                <div className="max-h-72 overflow-auto rounded border font-mono text-[11px]">
                  {diffLines(before ?? "", after ?? "").map((line, index) => (
                    <div key={index} className={line.type === "added" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : line.type === "removed" ? "bg-red-500/10 text-red-700 dark:text-red-300" : "text-muted-foreground"}>
                      <span className="inline-block w-6 select-none px-1 text-right opacity-60">{line.type === "added" ? "+" : line.type === "removed" ? "−" : " "}</span>
                      <span className="whitespace-pre-wrap break-all">{line.value || " "}</span>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        ) : preview ? (
          <div className="space-y-2">
            <p className="text-sm font-medium">Preview v{preview.version.version_number}</p>
            <select className="w-full rounded border bg-background p-2 text-sm" value={selectedPath} onChange={(event) => setSelectedPath(event.target.value)}>
              {preview.files.map((file) => <option key={file.path} value={file.path}>{file.path}</option>)}
            </select>
            <pre className="max-h-64 overflow-auto rounded border p-2 text-xs">{preview.files.find((file) => file.path === selectedPath)?.content || "No file content"}</pre>
            <div className="space-y-2 rounded border p-2">
              <label className="block text-xs font-medium" htmlFor="compare-version">Compare against</label>
              <select id="compare-version" className="w-full rounded border bg-background p-2 text-sm" value={compareVersionId} onChange={(event) => setCompareVersionId(event.target.value)}>
                <option value="">Choose another snapshot</option>
                {versions.filter((version) => version.id !== preview.version.id).map((version) => (
                  <option key={version.id} value={version.id}>v{version.version_number} · {version.label || version.source}</option>
                ))}
              </select>
              <button type="button" disabled={busy || !compareVersionId} onClick={compare} className="inline-flex items-center gap-1 rounded border px-3 py-1 text-sm disabled:opacity-50"><GitCompareArrows className="h-3.5 w-3.5" /> Compare versions</button>
            </div>
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={() => setPreview(null)} className="rounded border px-3 py-1 text-sm">Back</button>
              <button type="button" disabled={busy} onClick={restore} className="rounded bg-primary px-3 py-1 text-sm text-primary-foreground">Restore version</button>
            </div>
          </div>
        ) : (
          <div className="max-h-[60vh] space-y-2 overflow-auto scrollbar-slim">
            {loading ? (
              <div className="flex items-center gap-2 py-6 text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Loading versions…</div>
            ) : versions.length === 0 ? (
              <p className="py-6 text-center text-sm text-muted-foreground">No versions recorded yet</p>
            ) : versions.map((version) => (
              <div key={version.id} className="rounded-md border border-border bg-background/50 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono text-[11px]">v{version.version_number} · {version.label || version.source}</p>
                  <span className="font-mono text-[10px] text-muted-foreground">{formatDateTime(version.created_date)}</span>
                </div>
                {version.summary && <p className="mt-1 line-clamp-2 text-[11.5px] text-muted-foreground">{version.summary}</p>}
                <p className="mt-1 text-[10px] text-muted-foreground">{version.files_count ?? 0} files</p>
                <button type="button" disabled={busy} onClick={() => showPreview(version)} className="mt-2 rounded border px-2 py-1 text-xs disabled:opacity-50">Preview files</button>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
