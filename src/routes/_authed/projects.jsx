import { useCallback, useEffect, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Loader2, Plus, Search, SlidersHorizontal } from "lucide-react";
import { toast } from "sonner";
import { dataClient } from "@/api/dataClient";
import ProjectCard from "@/components/Projects/ProjectCard";
import ProjectMenu from "@/components/Projects/ProjectMenu";
import RenameProjectDialog from "@/components/Projects/RenameProjectDialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { deleteProject, duplicateProject } from "@/lib/projectData";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authed/projects")({
  ssr: false,
  head: () => ({ meta: [{ title: "Projects · builder.wajeehcode.com" }] }),
  component: ProjectsPage,
});

const FILTERS = [
  { key: "all", label: "All" },
  { key: "generated", label: "Generated" },
  { key: "draft", label: "Draft" },
  { key: "failed", label: "Failed" },
];

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function ProjectsPage() {
  const navigate = useNavigate();
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  const [renaming, setRenaming] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (search, status) => {
    setLoading(true);
    try {
      const clauses = [];
      if (status !== "all") clauses.push({ status });
      const term = search.trim();
      if (term) {
        const pattern = { $regex: escapeRegex(term), $options: "i" };
        clauses.push({ $or: [{ name: pattern }, { description: pattern }, { stack_label: pattern }] });
      }
      const query = clauses.length > 1 ? { $and: clauses } : (clauses[0] ?? {});
      const page = await dataClient.entities.Project.filter(query, { sort: "-created_date", limit: 60 });
      setProjects(Array.isArray(page) ? page : (page.items ?? []));
    } catch (error) {
      if (search.trim()) {
        // Search operators are a convenience: fall back to a local match rather than an empty screen.
        try {
          const page = await dataClient.entities.Project.filter(
            status !== "all" ? { status } : {},
            { sort: "-created_date", limit: 60 },
          );
          const items = Array.isArray(page) ? page : (page.items ?? []);
          const term = search.trim().toLowerCase();
          setProjects(
            items.filter((project) =>
              [project.name, project.description, project.stack_label]
                .filter(Boolean)
                .some((value) => value.toLowerCase().includes(term)),
            ),
          );
        } catch (fallbackError) {
          toast.error(fallbackError?.message ?? "Could not load your projects");
        }
      } else {
        toast.error(error?.message ?? "Could not load your projects");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => load(query, filter), 250);
    return () => clearTimeout(timer);
  }, [query, filter, load]);

  const handleRename = async (name) => {
    try {
      await dataClient.entities.Project.update(renaming.id, { name });
      toast.success("Project renamed");
      setRenaming(null);
      load(query, filter);
    } catch (error) {
      toast.error(error?.message ?? "Could not rename the project");
    }
  };

  const handleDuplicate = async (project) => {
    setBusy(true);
    try {
      const copy = await duplicateProject(project);
      toast.success("Project duplicated");
      load(query, filter);
      navigate({ to: "/workspace/$projectId", params: { projectId: copy.id } });
    } catch (error) {
      toast.error(error?.message ?? "Could not duplicate the project");
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteProject(deleting);
      toast.success("Project deleted");
      setDeleting(null);
      load(query, filter);
    } catch (error) {
      toast.error(error?.message ?? "Could not delete the project");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">Projects</p>
          <h1 className="mt-1 text-[22px] font-semibold tracking-tight text-foreground">All projects</h1>
          <p className="mt-1 text-[12.5px] text-muted-foreground">
            {projects.length} project{projects.length === 1 ? "" : "s"} in your workspace
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate({ to: "/new" })}
          className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground"
        >
          <Plus className="h-4 w-4" /> New project
        </button>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by name, description or stack…"
            className="h-9 w-full rounded-md border border-border bg-card pl-8 pr-3 text-[12.5px] text-foreground placeholder:text-muted-foreground/70 focus:border-primary/50 focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-1 rounded-md border border-border bg-card p-1">
          <SlidersHorizontal className="ml-1 h-3.5 w-3.5 text-muted-foreground" />
          {FILTERS.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => setFilter(item.key)}
              className={cn(
                "rounded px-2 py-1 font-mono text-[10.5px] transition-colors",
                filter === item.key ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-20 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="font-mono text-[12px]">Loading projects…</span>
        </div>
      ) : projects.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-card/40 p-10 text-center">
          <p className="text-[14px] font-medium text-foreground">
            {query || filter !== "all" ? "No projects match that search" : "No projects yet"}
          </p>
          <p className="mx-auto mt-1 max-w-sm text-[12.5px] text-muted-foreground">
            {query || filter !== "all"
              ? "Try a different term or clear the filters."
              : "Describe an idea, choose any technology stack, and generate a complete multi-file project."}
          </p>
          {!query && filter === "all" && (
            <button
              type="button"
              onClick={() => navigate({ to: "/new" })}
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[12.5px] font-medium text-primary-foreground"
            >
              <Plus className="h-4 w-4" /> Create your first project
            </button>
          )}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {projects.map((project) => (
            <ProjectCard
              key={project.id}
              project={project}
              onOpen={() => navigate({ to: "/workspace/$projectId", params: { projectId: project.id } })}
              menu={
                <ProjectMenu
                  project={project}
                  onRename={setRenaming}
                  onDuplicate={handleDuplicate}
                  onDelete={setDeleting}
                />
              }
            />
          ))}
        </div>
      )}

      <RenameProjectDialog
        project={renaming}
        open={Boolean(renaming)}
        onClose={() => setRenaming(null)}
        onSubmit={handleRename}
      />

      <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[15px]">Delete {deleting?.name}?</AlertDialogTitle>
            <AlertDialogDescription className="text-[12.5px]">
              This permanently removes the project, its files, versions and assistant history.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} disabled={busy}>
              {busy ? "Deleting…" : "Delete project"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}