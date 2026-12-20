import { ArrowRight, FileCode2 } from "lucide-react";
import StackBadge from "@/components/Projects/StackBedge";
import { formatDate } from "@/lib/format";

const STATUS = {
  generated: { label: "Generated", cls: "border-success/30 bg-success/10 text-success" },
  generating: { label: "Generating", cls: "border-primary/30 bg-primary/10 text-primary" },
  needs_attention: { label: "Needs attention", cls: "border-primary/30 bg-primary/5 text-primary" },
  draft: { label: "Draft", cls: "border-border bg-secondary text-muted-foreground" },
  failed: { label: "Failed", cls: "border-destructive/40 bg-destructive/10 text-destructive" },
};

export default function ProjectCard({ project, onOpen, menu }) {
  const status = STATUS[project.status] ?? STATUS.draft;

  return (
    <div className="group relative flex h-full flex-col rounded-lg border border-border bg-card transition-colors hover:border-primary/40">
      <button
        type="button"
        onClick={() => onOpen?.(project)}
        aria-label={`Open ${project.name}`}
        className="absolute inset-0 z-0 rounded-lg"
      />

      <div className="pointer-events-none relative z-10 flex flex-1 flex-col gap-3 p-4">
        <div className="min-w-0 pr-8">
          <h3 className="truncate text-[15px] font-medium text-foreground">{project.name}</h3>
          <p className="mt-1 line-clamp-2 min-h-[40px] text-[12.5px] leading-5 text-muted-foreground">
            {project.description || project.idea || "No description yet."}
          </p>
        </div>

        <div className="flex flex-wrap gap-1">
          {(project.tech_tags ?? []).slice(0, 4).map((tag, index) => (
            <StackBadge key={tag} label={tag} tone={index % 2 === 0 ? "cyan" : "violet"} />
          ))}
        </div>

        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-border pt-3 font-mono text-[10.5px] text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <FileCode2 className="h-3.5 w-3.5" />
            {project.file_count ?? 0} files
          </span>
          <span>{formatDate(project.created_date)}</span>
          <span className={`rounded border px-1.5 py-0.5 ${status.cls}`}>{status.label}</span>
          <ArrowRight className="h-3.5 w-3.5 opacity-0 transition-opacity group-hover:opacity-100" />
        </div>
      </div>

      {menu ? <div className="absolute right-2 top-2 z-20">{menu}</div> : null}
    </div>
  );
}