import { useEffect, useState } from "react";
import { GitBranch, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { appData } from "@/api/appData";
import { versionRequest } from "@/api/versions";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDateTime } from "@/lib/format";

export default function VersionHistoryDialog({ project, open, onOpenChange }) {
  const [versions, setVersions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState(null);
  const [selectedPath, setSelectedPath] = useState("");

  useEffect(() => {
    if (!open || !project?.id) return;
    let cancelled = false;
    setLoading(true);
    setError("");
    setPreview(null);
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
        {preview ? (
          <div className="space-y-2">
            <p className="text-sm font-medium">Preview v{preview.version.version_number}</p>
            <select className="w-full rounded border bg-background p-2 text-sm" value={selectedPath} onChange={(event) => setSelectedPath(event.target.value)}>
              {preview.files.map((file) => <option key={file.path} value={file.path}>{file.path}</option>)}
            </select>
            <pre className="max-h-64 overflow-auto rounded border p-2 text-xs">{preview.files.find((file) => file.path === selectedPath)?.content || "No file content"}</pre>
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
