import { useEffect, useMemo, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Cpu, Layers, Loader2, MessageCircle, Send, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { appData } from "@/api/appData";
import { useAuth } from "@/lib/AuthContext";
import IdeaInput from "@/components/new/IdeaInput";
import StackSelector from "@/components/new/StackSelector";
import GenerationProgress from "@/components/new/GenerationProgress";
import StackBadge from "@/components/Projects/StackBedge";
import { APP_TYPES, DEPLOYMENT_OPTIONS, PRESET_BY_KEY } from "@/lib/stackPreset";
import { generateProjectContent, persistGeneration, recordGenerationFailure } from "@/lib/generation";
import { completeText, planProject, reserveMessageCredit } from "@/lib/ai-fns";
import { stackBrief } from "@/lib/stackPreset";
import { formatResetCountdown, hasNoMessageCredits, useCredits } from "@/lib/useCredits";
import { validateGeneratedProject } from "@/lib/validateProject";
import { getProvider } from "@/lib/ai/providers";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export const Route = createFileRoute("/_authed/new")({
  head: () => ({ meta: [{ title: "New project · aibuilder.wajeeh-codes.com" }] }),
  component: NewProjectPage,
});

const INITIAL = {
  mode: "auto",
  presetKey: "",
  idea: "",
  name: "",
  description: "",
  app_type: "",
  deployment: "No preference",
  language: "",
  framework: "",
  frontend: "",
  backend: "",
  database: "",
  auth_system: "",
  styling: "",
  custom_stack: "",
};

const deriveName = (idea) => {
  const words = idea
    .replace(/[^\w\s-]/g, " ")
    .trim()
    .split(/\s+/)
    .slice(0, 4)
    .join(" ");
  return words ? words.replace(/\b\w/g, (char) => char.toUpperCase()) : "Untitled project";
};

function NewProjectPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { credits } = useCredits();
  const noMessageCredits = hasNoMessageCredits(credits);
  const noProjectSlots = Boolean(credits && credits.projects.remaining <= 0);
  const [form, setForm] = useState(INITIAL);
  const [creationMode, setCreationMode] = useState("plan");
  const [discussionMessages, setDiscussionMessages] = useState([]);
  const [discussionInput, setDiscussionInput] = useState("");
  const [discussing, setDiscussing] = useState(false);
  const [provider] = useState({ key: "gemini", model: "gemini-3.8-flash", baseUrl: "" });
  const [plan, setPlan] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");
  const [createdId, setCreatedId] = useState(null);

  useEffect(() => {
    const defaults = user?.defaults;
    if (!defaults) return;
    setForm((previous) => ({
      ...previous,
      language: previous.language || defaults.language || "",
      frontend: previous.frontend || defaults.frontend || "",
      backend: previous.backend || defaults.backend || "",
      database: previous.database || defaults.database || "",
    }));
  }, [user?.defaults]);

  const patch = (values) => {
    setPlan(null);
    setError("");
    setForm((previous) => ({ ...previous, ...values }));
  };

  const tags = useMemo(() => {
    if (form.mode === "auto") return [];
    if (form.mode === "preset") return PRESET_BY_KEY[form.presetKey]?.tags ?? [];
    return [form.language, form.framework, form.frontend, form.backend, form.database]
      .filter((value) => value && value.trim())
      .slice(0, 4);
  }, [form]);

  const stackLabel = useMemo(() => {
    if (form.mode === "auto") return "Automatic stack selection";
    if (form.mode === "preset") return PRESET_BY_KEY[form.presetKey]?.label ?? "Custom stack";
    const parts = [form.language, form.framework, form.frontend, form.backend, form.database].filter(
      (value) => value && value.trim(),
    );
    return parts.length ? parts.join(" · ") : "Custom stack";
  }, [form]);

  const handleGenerate = async () => {
    setError("");
    setPlan(null);
    if (form.idea.trim().length < 20) {
      setError("Describe the project in at least a couple of sentences so the engine has something to build.");
      return;
    }
    if (form.mode === "custom" && !tags.length && !form.custom_stack.trim()) {
      setError("Add at least one technology, or describe your stack in the custom notes field.");
      return;
    }

    setGenerating(true);
    setProgress({ phase: "planning", message: "Designing your architecture and file plan…", percent: 6 });
    try {
      const stack = stackBrief({ ...form, stack_label: form.mode === "auto" ? "" : stackLabel });
      const result = await planProject({
        data: {
          idea: form.idea.trim(),
          name: form.name.trim() || deriveName(form.idea),
          stack,
          providerKey: "gemini",
          model: "gemini-3.8-flash",
        },
      });
      if (!result?.plan?.files?.length) {
        throw new Error("The AI did not return a usable file plan. Please refine your description and try again.");
      }
      setPlan(result.plan);
      setCreationMode("build");
      setProgress({
        phase: "planned",
        message: `Plan ready: ${result.plan.files.length} files to review`,
        percent: 18,
        plan: result.plan,
      });
    } catch (planningError) {
      setError(planningError?.message ?? "Planning failed. Please try again.");
    } finally {
      setGenerating(false);
    }
  };

  const handleDiscuss = async () => {
    const message = discussionInput.trim();
    if (!message || discussing) return;
    const nextMessages = [...discussionMessages, { role: "user", content: message }];
    setDiscussionMessages(nextMessages);
    setDiscussionInput("");
    setDiscussing(true);
    try {
      const transcript = nextMessages.slice(-16).map((item) => `${item.role === "user" ? "Developer" : "Assistant"}: ${item.content}`).join("\n\n");
      const result = await completeText({
        data: {
          providerKey: "gemini",
          model: "gemini-3.8-flash",
          system: "You are the Discuss mode assistant inside Wajeeh AI Builder. Help the developer explore, clarify and improve a software idea. Ask useful questions, explain trade-offs and identify missing requirements. This mode is discussion only: do not generate source files, code patches, project scaffolds or claim that anything has been built. Keep the conversation practical and concise.",
          prompt: `PROJECT IDEA SO FAR:\n${form.idea.trim() || "The developer has not written a project brief yet."}\n\nDISCUSSION\n${transcript}\n\nRespond to the developer's latest message.`,
          maxChars: 7000,
        },
      });
      setDiscussionMessages([...nextMessages, { role: "assistant", content: result.text || "I could not produce a response. Please try again." }]);
    } catch (discussionError) {
      setDiscussionMessages([...nextMessages, { role: "assistant", content: `I couldn't complete that response: ${discussionError?.message ?? "Unknown error"}` }]);
    } finally {
      setDiscussing(false);
    }
  };

  const handleApprove = async () => {
    if (!plan || generating) return;
    setError("");
    const payload = {
      name: form.name.trim() || deriveName(form.idea),
      description: form.description.trim() || form.idea.trim().slice(0, 200),
      idea: form.idea.trim(),
      stack_mode: form.mode,
      stack_label: plan.resolved_stack?.stack_label || stackLabel,
      tech_tags: plan.tech_tags?.length ? plan.tech_tags : tags,
      app_type: plan.resolved_stack?.app_type || form.app_type,
      language: plan.resolved_stack?.language || form.language,
      framework: plan.resolved_stack?.framework || form.framework,
      frontend: plan.resolved_stack?.frontend || form.frontend,
      backend: plan.resolved_stack?.backend || form.backend,
      database: plan.resolved_stack?.database || form.database,
      auth_system: plan.resolved_stack?.auth_system || form.auth_system,
      styling: plan.resolved_stack?.styling || form.styling,
      deployment: plan.resolved_stack?.deployment || form.deployment,
      custom_stack: form.custom_stack,
      status: "generating",
      ai_provider: "gemini",
      ai_model: "gemini-3.8-flash",
    };

    setGenerating(true);
    setProgress({ phase: "starting", message: "Creating your approved project…", percent: 2, plan });
    const startedAt = Date.now();
    let project;
    const buildCreditKey = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    try {
      await reserveMessageCredit(buildCreditKey);
      project = await appData.entities.Project.create(payload);
      window.dispatchEvent(new Event("wajeeh:credits-updated"));
      setCreatedId(project.id);

      const { files } = await generateProjectContent({
        project,
        plan,
        providerKey: "gemini",
        model: "gemini-3.8-flash",
        baseUrl: "",
        creditKey: buildCreditKey,
        onProgress: setProgress,
      });

      const validationReport = validateGeneratedProject({ plan, files });
      setProgress({
        phase: "validation",
        message: validationReport.summary,
        percent: 94,
        plan,
        validation: validationReport,
      });
      const finalProject = {
        ...project,
        name: form.name.trim() ? project.name : plan.project_name || project.name,
      };
      await persistGeneration({
        project: finalProject,
        plan,
        files,
        providerKey: "gemini",
        model: "gemini-3.8-flash",
        durationMs: Date.now() - startedAt,
        startedAt,
        validationReport,
      });

      if (validationReport.passed) {
        toast.success(`Generated ${files.length} files · structural checks passed`);
      } else {
        toast.warning(`Generated ${files.length} files · some structural checks need attention`);
      }
      navigate({ to: "/workspace/$projectId", params: { projectId: project.id } });
    } catch (generationError) {
      if (project) {
        await recordGenerationFailure({
          project,
          providerKey: "gemini",
          model: "gemini-3.8-flash",
          durationMs: Date.now() - startedAt,
          error: generationError,
        }).catch(() => {});
      }
      setError(generationError?.message ?? "Generation failed. Try again.");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-muted-foreground">New project</p>
        <h1 className="mt-1 text-[22px] font-semibold tracking-tight text-foreground">Build a project in any stack</h1>
        <p className="mt-1 max-w-2xl text-[12.5px] text-muted-foreground">
          Describe the idea, choose or invent a technology stack, and the engine produces a complete multi-file project
          you can edit, preview and export.
        </p>
      </div>

      <div className="flex flex-wrap gap-1 rounded-lg border border-border bg-card p-1">
        {[
          { id: "discuss", label: "Discuss", detail: "Explore the idea", icon: MessageCircle },
          { id: "plan", label: "Plan", detail: "Design the architecture", icon: Layers },
          { id: "build", label: "Build", detail: "Generate approved files", icon: Sparkles },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setCreationMode(item.id)}
            className={`flex min-w-0 flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-left transition-colors ${creationMode === item.id ? "bg-secondary text-foreground" : "text-muted-foreground hover:bg-secondary/60"}`}
          >
            <item.icon className="h-4 w-4 shrink-0" />
            <span className="min-w-0">
              <span className="block text-[12px] font-medium">{item.label}</span>
              <span className="hidden text-[10px] sm:block">{item.detail}</span>
            </span>
          </button>
        ))}
      </div>

      {noProjectSlots && (
        <div className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-[11.5px] leading-5 text-foreground">
          You have reached the {credits.projects.limit}-project limit. Delete an existing project to free a slot before building another one.
        </div>
      )}
      {noMessageCredits && (
        <div className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-[11.5px] leading-5 text-foreground">
          Your message balance is exhausted. You can keep editing your draft, but sending, planning and building are paused until the relevant balance resets.
          {credits?.daily.remaining <= 0 && credits?.daily.resets_at && <span className="ml-1 text-muted-foreground">Daily reset: {formatResetCountdown(credits.daily.resets_at)}.</span>}
          {credits?.monthly.remaining <= 0 && credits?.monthly.resets_at && <span className="ml-1 text-muted-foreground">Monthly reset: {formatResetCountdown(credits.monthly.resets_at)}.</span>}
        </div>
      )}

      {creationMode === "discuss" && (
        <section className="flex min-h-[65vh] flex-col rounded-lg border border-border bg-card">
          <div className="border-b border-border px-4 py-3">
            <h2 className="flex items-center gap-2 text-[14px] font-medium text-foreground"><MessageCircle className="h-4 w-4 text-primary" /> Discuss your idea</h2>
            <p className="mt-1 text-[11.5px] text-muted-foreground">Explore requirements and decisions. Discuss mode does not create or modify project files.</p>
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
            {discussionMessages.length === 0 ? (
              <div className="mx-auto mt-10 max-w-lg rounded-lg border border-dashed border-border p-6 text-center">
                <p className="text-[13px] font-medium text-foreground">Start with a question or rough idea</p>
                <p className="mt-1 text-[12px] leading-5 text-muted-foreground">Ask about features, architecture, users, data, platforms or trade-offs before planning anything.</p>
              </div>
            ) : discussionMessages.map((item, index) => (
              <div key={index} className={`max-w-[85%] rounded-lg px-3 py-2.5 text-[12.5px] leading-6 whitespace-pre-wrap ${item.role === "user" ? "ml-auto bg-primary/10 text-foreground" : "mr-auto border border-border bg-background text-foreground"}`}>
                <p className="mb-1 font-mono text-[9px] uppercase tracking-wider text-muted-foreground">{item.role === "user" ? "You" : "Builder assistant"}</p>
                {item.content}
              </div>
            ))}
            {discussing && <p className="text-[11px] text-muted-foreground">Thinking through your idea…</p>}
          </div>
          <div className="border-t border-border p-3">
            <textarea
              value={discussionInput}
              onChange={(event) => setDiscussionInput(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void handleDiscuss(); } }}
              rows={3}
              placeholder="Ask a question or add more detail…"
              className="w-full resize-y rounded-md border border-border bg-background px-3 py-2 text-[12.5px] leading-5 text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none"
            />
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                disabled={!discussionMessages.length}
                onClick={() => {
                  const brief = discussionMessages.map((item) => `${item.role === "user" ? "Developer" : "Assistant"}: ${item.content}`).join("\n\n");
                  setForm((previous) => ({ ...previous, idea: [previous.idea.trim(), brief].filter(Boolean).join("\n\n") }));
                  setPlan(null);
                  setCreationMode("plan");
                }}
                className="text-[11px] text-muted-foreground underline disabled:opacity-40"
              >
                Use discussion as project brief
              </button>
              <button
                type="button"
                onClick={() => void handleDiscuss()}
                disabled={discussing || !discussionInput.trim() || noMessageCredits}
                className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[12px] font-medium text-primary-foreground disabled:opacity-50"
              >
                {discussing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                Send
              </button>
            </div>
          </div>
        </section>
      )}

      {creationMode === "build" && (
        <section className="rounded-lg border border-border bg-card p-5">
          <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Build approval</p>
          {plan ? (
            <>
              <h2 className="mt-1 text-[17px] font-semibold text-foreground">Review the approved architecture</h2>
              <p className="mt-2 text-[12px] leading-6 text-muted-foreground">{plan.architecture}</p>
              <div className="mt-4 rounded-md border border-border bg-background/60 p-3">
                <p className="font-mono text-[10px] uppercase text-muted-foreground">Resolved stack</p>
                <p className="mt-1 text-[13px] font-medium text-foreground">{plan.resolved_stack?.stack_label}</p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {["app_type", "language", "framework", "frontend", "backend", "database", "auth_system", "styling", "deployment"].map((key) => (
                    <p key={key} className="text-[11px] text-muted-foreground"><span className="capitalize">{key.replaceAll("_", " ")}:</span> <span className="text-foreground">{plan.resolved_stack?.[key]}</span></p>
                  ))}
                </div>
              </div>
              <p className="mt-3 text-[12px] text-muted-foreground">{plan.files.length} files are planned. No files are generated until you approve this step.</p>
              {plan.assumptions && <p className="mt-2 whitespace-pre-wrap text-[11.5px] leading-5 text-muted-foreground">Assumptions: {plan.assumptions}</p>}
              {plan.incompatibilities && <p className="mt-2 whitespace-pre-wrap text-[11.5px] leading-5 text-destructive">Compatibility notes: {plan.incompatibilities}</p>}
              <button
                type="button"
                onClick={handleApprove}
                disabled={generating || noMessageCredits || noProjectSlots}
                className="mt-5 inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-[13px] font-medium text-primary-foreground disabled:opacity-50"
              >
                {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                {generating ? "Building…" : "Approve plan & build project"}
              </button>
              {error && <p className="mt-3 text-[12px] text-destructive">{error}</p>}
              {generating && <div className="mt-4"><GenerationProgress progress={progress} error={error} /></div>}
            </>
          ) : (
            <>
              <h2 className="mt-1 text-[17px] font-semibold text-foreground">A plan is needed before building</h2>
              <p className="mt-2 text-[12px] leading-5 text-muted-foreground">Switch to Plan, describe your project and review the architecture. Build becomes available after the planner returns a complete plan.</p>
              <button type="button" onClick={() => setCreationMode("plan")} className="mt-4 h-9 rounded-md bg-primary px-3 text-[12px] font-medium text-primary-foreground">Go to Plan</button>
            </>
          )}
        </section>
      )}

      {creationMode === "plan" && (
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5">
          <IdeaInput value={form.idea} onChange={(idea) => patch({ idea })} />
          <StackSelector form={form} onChange={patch} />

          <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
            <h2 className="text-[14px] font-medium text-foreground">Additional configuration</h2>
            <p className="mt-1 text-[12px] text-muted-foreground">All optional — the engine fills gaps and explains its assumptions.</p>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="font-mono text-[10.5px] text-muted-foreground">Project name</span>
                <input
                  value={form.name}
                  onChange={(event) => patch({ name: event.target.value })}
                  placeholder={deriveName(form.idea || "Untitled project")}
                  className="mt-1 h-9 w-full rounded-md border border-border bg-background/60 px-2.5 text-[12.5px] text-foreground placeholder:text-muted-foreground/60 focus:border-primary/50 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="font-mono text-[10.5px] text-muted-foreground">Application type</span>
                <Select value={form.app_type} onValueChange={(value) => patch({ app_type: value })}>
                  <SelectTrigger className="mt-1 h-9 text-[12.5px]">
                    <SelectValue placeholder="Choose a type" />
                  </SelectTrigger>
                  <SelectContent>
                    {APP_TYPES.map((type) => (
                      <SelectItem key={type} value={type} className="text-[12.5px]">
                        {type}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>

              <label className="block sm:col-span-2">
                <span className="font-mono text-[10.5px] text-muted-foreground">Project description</span>
                <input
                  value={form.description}
                  onChange={(event) => patch({ description: event.target.value })}
                  placeholder="One line shown on the project card"
                  className="mt-1 h-9 w-full rounded-md border border-border bg-background/60 px-2.5 text-[12.5px] text-foreground placeholder:text-muted-foreground/60 focus:border-primary/50 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="font-mono text-[10.5px] text-muted-foreground">Deployment preference</span>
                <Select value={form.deployment} onValueChange={(value) => patch({ deployment: value })}>
                  <SelectTrigger className="mt-1 h-9 text-[12.5px]">
                    <SelectValue placeholder="No preference" />
                  </SelectTrigger>
                  <SelectContent>
                    {DEPLOYMENT_OPTIONS.map((option) => (
                      <SelectItem key={option} value={option} className="text-[12.5px]">
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>
            </div>
          </section>
        </div>

        <aside className="space-y-3 lg:sticky lg:top-20">
          <div className="rounded-lg border border-border bg-card p-4">
            <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">summary</p>
            <h2 className="mt-1.5 truncate text-[14px] font-medium text-foreground">
              {form.name.trim() || deriveName(form.idea || "Untitled project")}
            </h2>
            <p className="mt-1 text-[11.5px] leading-5 text-muted-foreground">{stackLabel}</p>

            <div className="mt-2.5 flex flex-wrap gap-1">
              {tags.map((tag, index) => (
                <StackBadge key={tag} label={tag} tone={index % 2 === 0 ? "cyan" : "violet"} />
              ))}
            </div>

            {plan && !generating && (
              <div className="mt-3 rounded-md border border-primary/30 bg-primary/5 p-3">
                <p className="text-[12px] font-semibold text-foreground">Review your implementation plan</p>
                <p className="mt-1 max-h-24 overflow-y-auto text-[11px] leading-5 text-muted-foreground">{plan.architecture}</p>
                {plan.resolved_stack && (
                  <div className="mt-2 rounded border border-border bg-background/70 p-2">
                    <p className="font-mono text-[9px] uppercase tracking-wider text-muted-foreground">Resolved technology stack</p>
                    <p className="mt-1 text-[11px] font-medium text-foreground">{plan.resolved_stack.stack_label}</p>
                    <div className="mt-1 grid grid-cols-2 gap-x-2 gap-y-1 text-[10px] text-muted-foreground">
                      {["app_type", "language", "framework", "frontend", "backend", "database", "auth_system", "styling", "deployment"].map((key) => (
                        <p key={key} className="min-w-0"><span className="capitalize">{key.replaceAll("_", " ")}</span>: <span className="text-foreground">{plan.resolved_stack[key]}</span></p>
                      ))}
                    </div>
                  </div>
                )}
                <p className="mt-2 font-mono text-[10.5px] text-foreground">{plan.files.length} planned files</p>
                <ul className="mt-1 max-h-36 space-y-1 overflow-y-auto font-mono text-[10px] text-muted-foreground">
                  {plan.files.slice(0, 12).map((file) => <li key={file.path}>{file.path}</li>)}
                  {plan.files.length > 12 && <li>…and {plan.files.length - 12} more</li>}
                </ul>
                <button type="button" onClick={() => { setPlan(null); setProgress(null); }} className="mt-2 text-[10.5px] text-muted-foreground underline">
                  Edit project brief
                </button>
              </div>
            )}

            <div className="mt-3 flex items-center gap-2 rounded border border-border bg-background/50 px-2 py-1.5 font-mono text-[10.5px] text-muted-foreground">
              <Cpu className="h-3.5 w-3.5 text-success" />
              <span className="truncate">
                {getProvider(provider.key).name} · {provider.model || "automatic"}
              </span>
            </div>

            <button
              type="button"
              onClick={() => plan ? setCreationMode("build") : handleGenerate()}
              disabled={generating || noMessageCredits}
              className="mt-3 inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary text-[13px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {generating ? "Planning…" : plan ? "Continue to Build" : "Create plan"}
            </button>

            {error && !generating && (
              <div className="mt-2.5 rounded border border-destructive/40 bg-destructive/10 p-2">
                <p className="text-[11.5px] leading-5 text-destructive">{error}</p>
                {createdId && (
                  <button
                    type="button"
                    onClick={() => navigate({ to: "/workspace/$projectId", params: { projectId: createdId } })}
                    className="mt-1.5 font-mono text-[10.5px] text-foreground underline"
                  >
                    open the project workspace
                  </button>
                )}
              </div>
            )}

            <p className="mt-2.5 font-mono text-[10px] leading-4 text-muted-foreground">
              review the plan before generation · your chosen stack is preserved
            </p>
          </div>

          {generating && <GenerationProgress progress={progress} error={error} />}

          {!generating && (
            <div className="rounded-lg border border-border bg-card p-4">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">what happens</p>
              <ol className="mt-2 space-y-1.5 text-[11.5px] leading-5 text-muted-foreground">
                <li>1 · brief analysed and architecture designed</li>
                <li>2 · folders and files planned</li>
                <li>3 · source files written in your stack</li>
                <li>4 · dependencies, config and README included</li>
                <li>5 · workspace opens for editing and export</li>
              </ol>
            </div>
          )}
        </aside>
      </div>
      )}
    </div>
  );
}