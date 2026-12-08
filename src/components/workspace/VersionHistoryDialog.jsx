import { useEffect, useState } from "react";
import { GitBranch, Loader2 } from "lucide-react";
import { dataClient } from "@/api/dataClient";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { formatDateTime } from "@/lib/format";

export default function VersionHistoryDialog({ project, open, onOpenChange }) {
  const [versions, setVersions] = useState([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !project?.id) return;
    let cancelled = false;
    setLoading(true);
    dataClient.entities.ProjectVersion.filter({ project_id: project.id }, { sort: "-version_number", limit: 25 })
      .then((page) => {
        if (!cancelled) setVersions(Array.isArray(page) ? page : (page.items ?? []));
      })
      .catch(() => {
        if (!cancelled) setVersions([]);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, project?.id]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-[15px]">
            <GitBranch className="h-4 w-4 text-primary" /> Version history
          </DialogTitle>
          <DialogDescription className="text-[12px]">
            Every generation and applied AI change is recorded for this project.
          </DialogDescription>
        </DialogHeader>

        <div className="max-h-[60vh] space-y-2 overflow-auto scrollbar-slim">
          {loading ? (
            <div className="flex items-center gap-2 py-6 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span className="font-mono text-[11px]">Loading versions…</span>
            </div>
          ) : versions.length === 0 ? (
            <p className="py-6 text-center font-mono text-[11px] text-muted-foreground">No versions recorded yet</p>
          ) : (
            versions.map((version) => (
              <div key={version.id} className="rounded-md border border-border bg-background/50 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-mono text-[11px] text-foreground">
                    v{version.version_number} · {version.label || version.source}
                  </p>
                  <span className="font-mono text-[10px] text-muted-foreground">
                    {formatDateTime(version.created_date)}
                  </span>
                </div>
                {version.summary ? (
                  <p className="mt-1 line-clamp-2 text-[11.5px] leading-5 text-muted-foreground">{version.summary}</p>
                ) : null}
                <p className="mt-1 font-mono text-[10px] text-muted-foreground">
                  {version.files_count ?? 0} files
                  {version.changed_files?.length ? ` · ${version.changed_files.slice(0, 4).join(", ")}` : ""}
                </p>
              </div>
            ))
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}