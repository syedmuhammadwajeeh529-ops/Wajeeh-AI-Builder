import { useEffect, useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Bot, Code2, Files, Loader2, MonitorPlay } from "lucide-react";
import { toast } from "sonner";
import { appData } from "@/api/appData";
import { useAuth } from "@/lib/AuthContext";
import FileTree from "@/components/workspace/FileTree";
import EditorPane from "@/components/workspace/EditorPane";
import PreviewPane from "@/components/workspace/PreviewPane";
import AiAssistant from "@/components/workspace/AiAssistent";
import FileDialog from "@/components/workspace/FileDialog";
import WorkspaceHeader from "@/components/workspace/WorkspaceHeader";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { applyFileChanges, exportProjectZip, loadProjectFiles, recordVersion } from "@/lib/projectData";
import { selectFileContext } from "@/lib/ai/context";
import { modifyProjectFiles } from "@/lib/ai-fns";
import { validateGeneratedProject } from "@/lib/validateProject";
import { stackBrief } from "@/lib/stackPreset";
import { detectLanguage } from "@/lib/languages";
import { baseName } from "@/lib/tree";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authed/workspace/$projectId")({
  head: () => ({ meta: [{ title: "Project workspace · aibuilder.wajeeh-codes.com" }] }),
  component: WorkspacePage,
});

function WorkspacePage() {
  const { projectId } = Route.useParams();
  const { user } = useAuth();
  const editorFontSize = Number(user?.preferences?.editorFontSize) || 13;
  const [project, setProject] = useState(null);
  const [files, setFiles] = useState([]);
  const [messages, setMessages] = useState([]);
  const [conversation, setConversation] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [tabs, setTabs] = useState([]);
  const [activePath, setActivePath] = useState(null);
  const [drafts, setDrafts] = useState({});
  const [saving, setSaving] = useState(false);
  const [sending, setSending] = useState(false);
  const [pending, setPending] = useState(null);
  const [applying, setApplying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [stage, setStage] = useState("code");
  const [mobileView, setMobileView] = useState("stage");
  const [dialog, setDialog] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [proj, fileList, messagePage, conversationPage] = await Promise.all([
          appData.entities.Project.get(projectId),
          loadProjectFiles(projectId),
          appData.entities.ChatMessage.filter({ project_id: projectId }, { sort: "created_date", limit: 100 }),
          appData.entities.ChatConversation.filter({ project_id: projectId }, { limit: 1 }),
        ]);
        if (cancelled) return;
        const list = Array.isArray(messagePage) ? messagePage : (messagePage.items ?? []);
        const conversations = Array.isArray(conversationPage) ? conversationPage : (conversationPage.items ?? []);
        setProject(proj);
        setFiles(fileList);
        setMessages(list);
        setConversation(conversations[0] ?? null);
        const entry =
          fileList.find((file) => file.path === "index.html") ??
          fileList.find((file) =>
            /(^|\/)(main|app|index|server|program)\.(py|js|ts|jsx|tsx|java|cs|php|dart|go|rs)$/i.test(file.path),
          ) ??
          fileList.find((file) => file.path.toLowerCase().endsWith("readme.md")) ??
          fileList.find((file) => file.kind !== "folder");
        if (entry) {
          setTabs([entry.path]);
          setActivePath(entry.path);
        }
        const pendingMessage = [...list].reverse().find((message) => message.status === "pending_review" && message.changes);
        if (pendingMessage) {
          try {
            const changes = JSON.parse(pendingMessage.changes);
            if (changes.length) setPending({ messageId: pendingMessage.id, changes, reply: pendingMessage.content });
          } catch {
            /* ignore malformed proposals */
          }
        }
      } catch (error) {
        if (!cancelled) setLoadError(error?.message ?? "Could not open this project.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId]);

  const fileCount = useMemo(() => files.filter((file) => file.kind !== "folder").length, [files]);

  const openFile = (path) => {
    setTabs((previous) => (previous.includes(path) ? previous : [...previous, path]));
    setActivePath(path);
    setStage("code");
    setMobileView("stage");
  };

  const closeTab = (path) => {
    setTabs((previous) => {
      const next = previous.filter((tab) => tab !== path);
      if (path === activePath) setActivePath(next[next.length - 1] ?? null);
      return next;
    });
    setDrafts((previous) => {
      const next = { ...previous };
      delete next[path];
      return next;
    });
  };

  const refreshValidation = async (nextFiles) => {
    if (!project) return null;
    const report = validateGeneratedProject({
      plan: {
        files: nextFiles.map((file) => ({ path: file.path })),
        resolved_stack: project,
        previewable: project.previewable,
        run_instructions: project.run_instructions,
      },
      files: nextFiles,
    });
    const status = report.passed ? "generated" : "needs_attention";
    const fileCount = nextFiles.filter((file) => file.kind !== "folder").length;
    await appData.entities.Project.update(project.id, { status, validation_report: report, file_count: fileCount });
    setProject((previous) => previous ? { ...previous, status, validation_report: report, file_count: fileCount } : previous);
    return report;
  };

  const saveActive = async () => {
    const file = files.find((item) => item.path === activePath);
    const content = drafts[activePath];
    if (!file || content === undefined) return;
    setSaving(true);
    try {
      await appData.entities.ProjectFile.update(file.id, { content, size: content.length });
      const nextFiles = files.map((item) => (item.id === file.id ? { ...item, content, size: content.length } : item));
      setFiles(nextFiles);
      await refreshValidation(nextFiles);
      setDrafts((previous) => {
        const next = { ...previous };
        delete next[activePath];
        return next;
      });
      toast.success("File saved");
    } catch (error) {
      toast.error(error?.message ?? "Could not save the file");
    } finally {
      setSaving(false);
    }
  };

  const refreshFiles = async () => {
    const list = await loadProjectFiles(projectId);
    setFiles(list);
    return list;
  };

  const submitDialog = async (rawValue) => {
    const mode = dialog?.mode;
    const parent = dialog?.parent ?? "";
    try {
      if (mode === "rename") {
        const target = dialog.node.path;
        const nextPath = rawValue.replace(/^\/+/, "");
        if (!nextPath || nextPath === target) {
          setDialog(null);
          return;
        }
        const affected = files.filter((file) => file.path === target || file.path.startsWith(`${target}/`));
        for (const file of affected) {
          const replaced = file.path.replace(target, nextPath);
          await appData.entities.ProjectFile.update(file.id, {
            path: replaced,
            name: baseName(replaced),
            language: file.kind === "folder" ? file.language : detectLanguage(replaced),
          });
        }
        setTabs((previous) =>
          previous.map((tab) => (tab === target || tab.startsWith(`${target}/`) ? tab.replace(target, nextPath) : tab)),
        );
        setActivePath((previous) =>
          previous && (previous === target || previous.startsWith(`${target}/`)) ? previous.replace(target, nextPath) : previous,
        );
        const refreshed = await refreshFiles();
        await refreshValidation(refreshed);
        toast.success("Renamed");
      } else {
        const path = `${parent ? `${parent}/` : ""}${rawValue.replace(/^\/+/, "")}`;
        if (files.some((file) => file.path === path)) {
          toast.error("That path already exists");
          return;
        }
        const kind = mode === "create-folder" ? "folder" : "file";
        await appData.entities.ProjectFile.create({
          project_id: projectId,
          path,
          name: baseName(path),
          kind,
          language: kind === "file" ? detectLanguage(path) : "",
          content: "",
          size: 0,
        });
        const refreshed = await refreshFiles();
        await refreshValidation(refreshed);
        if (kind === "file") openFile(path);
        toast.success(kind === "folder" ? "Folder created" : "File created");
      }
      setDialog(null);
    } catch (error) {
      toast.error(error?.message ?? "That change could not be saved");
    }
  };

  const removeEntry = async () => {
    const node = confirmDelete;
    if (!node) return;
    try {
      const affected = files.filter((file) => file.path === node.path || file.path.startsWith(`${node.path}/`));
      for (const file of affected) await appData.entities.ProjectFile.delete(file.id);
      setTabs((previous) => previous.filter((tab) => !(tab === node.path || tab.startsWith(`${node.path}/`))));
      setActivePath((previous) =>
        previous && (previous === node.path || previous.startsWith(`${node.path}/`)) ? null : previous,
      );
      const refreshed = await refreshFiles();
      await refreshValidation(refreshed);
      toast.success("Deleted");
    } catch (error) {
      toast.error(error?.message ?? "Could not delete that entry");
    } finally {
      setConfirmDelete(null);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const count = await exportProjectZip(project, files);
      toast.success(`Exported ${count} files as a ZIP archive`);
    } catch (error) {
      toast.error(error?.message ?? "Export failed");
    } finally {
      setExporting(false);
    }
  };

  const handleSend = async (text) => {
    setSending(true);
    try {
      let activeConversation = conversation;
      if (!activeConversation) {
        activeConversation = await appData.entities.ChatConversation.create({
          project_id: projectId,
          title: "Project assistant",
          message_count: 0,
        });
        setConversation(activeConversation);
      }

      const userMessage = await appData.entities.ChatMessage.create({
        project_id: projectId,
        conversation_id: activeConversation.id,
        role: "user",
        content: text,
        status: "message",
      });
      setMessages((previous) => [...previous, userMessage]);

      // Hand the assistant the real file contents (open file's unsaved draft
      // included) so it edits what exists instead of rewriting blind.
      const { included, skipped } = selectFileContext({
        files: files.map((file) =>
          file.path === activePath && drafts[activePath] !== undefined
            ? { ...file, content: drafts[activePath] }
            : file,
        ),
        request: text,
        activePath,
      });

      const result = await modifyProjectFiles({
        data: {
          projectName: project.name,
          stack: stackBrief(project),
          architecture: project.architecture,
          fileTree: [
            ...included.map((file) => ({ path: file.path, language: file.language, content: file.content })),
            ...skipped.map((file) => ({ path: file.path })),
          ],
          request: text,
          providerKey: project.ai_provider || "gemini",
          model: project.ai_model,
        },
      });

      const assistantMessage = await appData.entities.ChatMessage.create({
        project_id: projectId,
        conversation_id: activeConversation.id,
        role: "assistant",
        content: result.reply,
        changes: JSON.stringify(result.changes),
        status: result.changes.length ? "pending_review" : "message",
        provider: project.ai_provider || "gemini",
        model: project.ai_model,
      });
      setMessages((previous) => [...previous, assistantMessage]);
      appData.entities.ChatConversation.update(activeConversation.id, {
        message_count: messages.length + 2,
        last_message_at: new Date().toISOString(),
      }).catch(() => {});
      if (result.changes.length) {
        setPending({ messageId: assistantMessage.id, changes: result.changes, reply: result.reply });
      }
    } catch (error) {
      toast.error(error?.message ?? "The assistant could not complete that request");
      try {
        const failure = await appData.entities.ChatMessage.create({
          project_id: projectId,
          role: "assistant",
          content: `The request failed: ${error?.message ?? "unknown error"}`,
          status: "failed",
        });
        setMessages((previous) => [...previous, failure]);
      } catch {
        /* keep the toast as the only signal */
      }
    } finally {
      setSending(false);
    }
  };

  const handleAccept = async () => {
    if (!pending) return;
    setApplying(true);
    try {
      const outcome = await applyFileChanges(projectId, pending.changes);
      await appData.entities.ChatMessage.update(pending.messageId, { status: "applied" });
      setMessages((previous) =>
        previous.map((message) => (message.id === pending.messageId ? { ...message, status: "applied" } : message)),
      );
      const refreshed = await refreshFiles();
      await refreshValidation(refreshed);
      setDrafts({});
      setTabs((previous) => previous.filter((path) => refreshed.some((file) => file.path === path)));
      setActivePath((previous) =>
        previous && refreshed.some((file) => file.path === previous) ? previous : null,
      );
      const updatedProject = await appData.entities.Project.get(projectId);
      setProject(updatedProject);
      await recordVersion(updatedProject, {
        label: "AI change",
        summary: pending.reply,
        changedFiles: pending.changes.map((change) => change.path),
        source: "ai_change",
      });
      const nextProject = await appData.entities.Project.get(projectId);
      setProject(nextProject);
      setPending(null);
      const parts = [
        outcome.created && `${outcome.created} added`,
        outcome.updated && `${outcome.updated} updated`,
        outcome.deleted && `${outcome.deleted} removed`,
      ].filter(Boolean);
      toast.success(parts.length ? `Applied — ${parts.join(", ")}` : "No files changed");
      return refreshed;
    } catch (error) {
      toast.error(error?.message ?? "Could not apply those changes");
    } finally {
      setApplying(false);
    }
  };

  const handleReject = async () => {
    if (!pending) return;
    try {
      await appData.entities.ChatMessage.update(pending.messageId, { status: "rejected" });
      setMessages((previous) =>
        previous.map((message) => (message.id === pending.messageId ? { ...message, status: "rejected" } : message)),
      );
    } catch (error) {
      toast.error(error?.message ?? "Could not discard those changes");
    }
    setPending(null);
  };

  if (loading) {
    return (
      <div className="flex h-[60vh] items-center justify-center gap-2 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span className="font-mono text-[12px]">Opening workspace…</span>
      </div>
    );
  }

  if (loadError || !project) {
    return (
      <div className="mx-auto max-w-md rounded-lg border border-border bg-card p-6 text-center">
        <p className="text-[14px] font-medium text-foreground">This project could not be opened</p>
        <p className="mt-1 text-[12.5px] text-muted-foreground">{loadError || "It may have been deleted."}</p>
        <Link
          to="/projects"
          className="mt-4 inline-flex h-9 items-center rounded-md bg-primary px-3 text-[12.5px] font-medium text-primary-foreground"
        >
          Back to projects
        </Link>
      </div>
    );
  }

  return (
    <div className="flex h-[calc(100vh-4rem-3.5rem)] flex-col overflow-hidden lg:h-[calc(100vh-4rem)]">
      <WorkspaceHeader project={project} onExport={handleExport} exporting={exporting} fileCount={fileCount} />

      {(project.incompatibilities || project.assumptions || project.validation_report) && (
        <details className="border-b border-border bg-violet/5 px-3 py-1.5">
          <summary className="cursor-pointer font-mono text-[10px] uppercase tracking-[0.14em] text-violet">
            engine notes
          </summary>
          <div className="mt-1.5 max-h-32 space-y-1.5 overflow-auto whitespace-pre-wrap text-[11.5px] leading-5 text-muted-foreground scrollbar-slim">
            {project.incompatibilities ? <p>Compatibility: {project.incompatibilities}</p> : null}
            {project.assumptions ? <p>Assumptions: {project.assumptions}</p> : null}
            {project.validation_report && (
              <div className="space-y-1.5 border-t border-border/60 pt-2">
                <p className="font-mono text-[10px] uppercase tracking-wider text-foreground">Structural checks · {project.validation_report.summary}</p>
                {(project.validation_report.checks ?? []).map((check) => (
                  <p key={check.id} className="text-[11px]">
                    <span className={check.status === "failed" ? "text-destructive" : check.status === "warning" ? "text-primary" : "text-success"}>
                      {check.status === "passed" ? "✓" : check.status === "warning" ? "!" : "×"} {check.label}
                    </span>
                    <span className="ml-1 text-muted-foreground">· {check.detail}</span>
                  </p>
                ))}
              </div>
            )}
          </div>
        </details>
      )}

      <div className="flex min-h-0 flex-1">
        <aside
          className={cn(
            "min-h-0 w-full shrink-0 border-r border-border bg-card/30 lg:block lg:w-60",
            mobileView === "files" ? "block" : "hidden",
          )}
        >
          <FileTree
            files={files}
            activePath={activePath}
            onSelect={openFile}
            onNewFile={(parent) => setDialog({ mode: "create-file", parent, initialValue: "" })}
            onNewFolder={(parent) => setDialog({ mode: "create-folder", parent, initialValue: "" })}
            onRename={(node) => setDialog({ mode: "rename", node, initialValue: node.path })}
            onDelete={(node) => setConfirmDelete(node)}
          />
        </aside>

        <section
          className={cn(
            "min-h-0 min-w-0 flex-1 flex-col lg:flex",
            mobileView === "stage" ? "flex" : "hidden",
          )}
        >
          <div className="flex items-center gap-1 border-b border-border bg-card/20 px-2 py-1">
            {[
              { key: "code", label: "Code", icon: Code2 },
              { key: "preview", label: "Preview", icon: MonitorPlay },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() => setStage(item.key)}
                className={cn(
                  "inline-flex h-7 items-center gap-1.5 rounded px-2 font-mono text-[11px] transition-colors",
                  stage === item.key ? "bg-secondary text-foreground" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <item.icon className="h-3.5 w-3.5" />
                {item.label}
              </button>
            ))}
            <span className="ml-auto hidden font-mono text-[10px] text-muted-foreground sm:inline">
              {activePath ?? ""}
            </span>
          </div>

          {stage === "code" ? (
            <EditorPane
              tabs={tabs}
              activePath={activePath}
              files={files}
              drafts={drafts}
              onSelect={setActivePath}
              onClose={closeTab}
              onChange={(path, content) => setDrafts((previous) => ({ ...previous, [path]: content }))}
              onSave={saveActive}
              saving={saving}
              fontSize={editorFontSize}
            />
          ) : (
            <PreviewPane project={project} files={files} />
          )}
        </section>

        <aside
          className={cn(
            "min-h-0 w-full shrink-0 border-l border-border lg:block lg:w-[340px]",
            mobileView === "chat" ? "block" : "hidden",
          )}
        >
          <AiAssistant
            project={project}
            messages={messages}
            onSend={handleSend}
            sending={sending}
            pending={pending}
            onAccept={handleAccept}
            onReject={handleReject}
            applying={applying}
            activePath={activePath}
          />
        </aside>
      </div>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-border bg-background/95 backdrop-blur lg:hidden">
        {[
          { key: "files", label: "Files", icon: Files },
          { key: "stage", label: stage === "code" ? "Code" : "Preview", icon: Code2 },
          { key: "preview", label: "Preview", icon: MonitorPlay },
          { key: "chat", label: "AI Chat", icon: Bot },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => {
              if (item.key === "preview") {
                setStage("preview");
                setMobileView("stage");
                return;
              }
              setMobileView(item.key);
            }}
            className={cn(
              "flex flex-col items-center gap-1 py-2.5 text-[10px]",
              (mobileView === item.key || (item.key === "preview" && mobileView === "stage" && stage === "preview"))
                ? "text-primary"
                : "text-muted-foreground",
            )}
          >
            <item.icon className="h-5 w-5" />
            {item.label}
          </button>
        ))}
      </nav>

      <FileDialog
        open={Boolean(dialog)}
        mode={dialog?.mode ?? "create-file"}
        initialValue={dialog?.initialValue ?? ""}
        onClose={() => setDialog(null)}
        onSubmit={submitDialog}
      />

      <AlertDialog open={Boolean(confirmDelete)} onOpenChange={(open) => !open && setConfirmDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="text-[15px]">Delete {confirmDelete?.name}?</AlertDialogTitle>
            <AlertDialogDescription className="text-[12.5px]">
              {confirmDelete?.kind === "folder"
                ? "This removes the folder and everything inside it from the project."
                : "This removes the file from the project."}{" "}
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={removeEntry}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}