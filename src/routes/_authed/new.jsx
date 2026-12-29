import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Cpu, Loader2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { appData } from "@/api/appData";
import { useAuth } from "@/lib/AuthContext";
import IdeaInput from "@/components/new/IdeaInput";
import StackSelector, { presetSelection } from "@/components/new/StackSelector";
import GenerationProgress from "@/components/new/GenerationProgress";
import StackBadge from "@/components/Projects/StackBedge";
import { APP_TYPES, DEPLOYMENT_OPTIONS, PRESET_BY_KEY } from "@/lib/stackPreset";
import { generateProjectContent, persistGeneration, recordGenerationFailure, recordGenerationCancellation } from "@/lib/generation";
import { askProjectQuestions, planProject, approveGenerationPlan, cancelGenerationJob } from "@/lib/ai-fns";
import { stackBrief } from "@/lib/stackPreset";
import { getProvider } from "@/lib/ai/providers";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { notifyAudioNotification } from "@/lib/audioNotifications";

export const Route = createFileRoute("/_authed/new")({
  head: () => ({ meta: [{ title: "New project · builder.wajeehcode.com" }] }),
  component: NewProjectPage,
});

const INITIAL = {
  generationMode: "auto",
  mode: "preset",
  presetKey: "fastapi",
  idea: "",
  name: "",
  description: "",
  app_type: "Auto-detect",
  deployment: "No preference",
  language: "Python",
  framework: "FastAPI",
  frontend: "None (API)",
  backend: "FastAPI",
  database: "PostgreSQL",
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
  const [form, setForm] = useState(INITIAL);
  const [provider] = useState({ key: "gemini", model: "gemini-3.8-flash", baseUrl: "" });
  const [plan, setPlan] = useState(null);
  const [questions, setQuestions] = useState(null);
  const [questionAnswers, setQuestionAnswers] = useState({});
  const [estimate, setEstimate] = useState(null);
  const [generating, setGenerating] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");
  const [createdId, setCreatedId] = useState(null);
  const [usageKey, setUsageKey] = useState("");
  const [jobId, setJobId] = useState("");
  const [canceling, setCanceling] = useState(false);
  const generationAbortRef = useRef(null);
  const pauseRequestedRef = useRef(false);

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
    const discoveryChanged = [
      "idea", "generationMode", "mode", "presetKey", "language",
      "framework", "frontend", "backend", "database", "custom_stack", "app_type",
    ].some((key) => Object.hasOwn(values, key));
    setPlan(null);
    if (discoveryChanged) {
      setQuestions(null);
      setQuestionAnswers({});
    }
    setEstimate(null);
    setError("");
    setForm((previous) => ({ ...previous, ...values }));
  };

  const updateQuestionAnswer = (id, value) => {
    setQuestionAnswers((previous) => ({ ...previous, [id]: value }));
    setPlan(null);
    setEstimate(null);
    setError("");
  };

  const tags = useMemo(() => {
    if (form.mode === "preset") return PRESET_BY_KEY[form.presetKey]?.tags ?? [];
    return [form.language, form.framework, form.frontend, form.backend, form.database]
      .filter((value) => value && value.trim())
      .slice(0, 4);
  }, [form]);

  const stackLabel = useMemo(() => {
    if (form.mode === "preset") return PRESET_BY_KEY[form.presetKey]?.label ?? "Custom stack";
    const parts = [form.language, form.framework, form.frontend, form.backend, form.database].filter(
      (value) => value && value.trim(),
    );
    return parts.length ? parts.join(" · ") : "Custom stack";
  }, [form]);

  const startGeneration = async (approvedPlan, approvedUsageKey, serverApproved = false) => {
    if (!approvedPlan || !approvedUsageKey) return;
    setError("");
    const payload = {
      name: form.name.trim() || deriveName(form.idea),
      description: form.description.trim() || form.idea.trim().slice(0, 200),
      idea: form.idea.trim(),
      stack_mode: form.mode,
      stack_label: stackLabel,
      tech_tags: tags,
      app_type: form.app_type === "Auto-detect" ? approvedPlan.project_type || "Other" : form.app_type,
      language: form.language,
      framework: form.framework,
      frontend: form.frontend,
      backend: form.backend,
      database: form.database,
      auth_system: form.auth_system,
      styling: form.styling,
      deployment: form.deployment,
      custom_stack: form.custom_stack,
      status: "generating",
      ai_provider: "gemini",
      ai_model: "gemini-3.8-flash",
    };

    setGenerating(true);
    setProgress({ phase: "starting", message: "Starting your project generation…", percent: 2, plan: approvedPlan });
    const startedAt = Date.now();
    const activeJobId = crypto.randomUUID();
    const abortController = new AbortController();
    generationAbortRef.current = abortController;
    pauseRequestedRef.current = false;
    setJobId(activeJobId);
    let project;

    try {
      if (!serverApproved) {
        await approveGenerationPlan({ data: { usageKey: approvedUsageKey, plan: approvedPlan } });
      }
      project = await appData.entities.Project.create(payload);
      setCreatedId(project.id);
      await appData.entities.Project.update(project.id, {
        generation_checkpoint: { plan: approvedPlan, usageKey: approvedUsageKey, providerKey: "auto", startedAt, jobId: activeJobId },
      });

      const { files } = await generateProjectContent({
        project,
        plan: approvedPlan,
        providerKey: "auto",
        baseUrl: "",
        usageKey: approvedUsageKey,
        jobId: activeJobId,
        signal: abortController.signal,
        shouldPause: () => pauseRequestedRef.current,
        checkpoint: true,
        onProgress: setProgress,
      });

      setProgress({ phase: "saving", message: "Saving your completed project…", percent: 94, plan: approvedPlan });
      const finalProject = {
        ...project,
        name: form.name.trim() ? project.name : approvedPlan.project_name || project.name,
      };
      await persistGeneration({
        project: finalProject,
        plan: approvedPlan,
        files,
        providerKey: "auto",
        durationMs: Date.now() - startedAt,
        startedAt,
        usageKey: approvedUsageKey,
        signal: abortController.signal,
        shouldPause: () => pauseRequestedRef.current,
        checkpoint: true,
      });

      notifyAudioNotification("complete");
      toast.success(`Generated ${files.length} files in ${Math.round((Date.now() - startedAt) / 1000)}s`);
      navigate({ to: "/workspace/$projectId", params: { projectId: project.id } });
    } catch (generationError) {
      const cancelled = abortController.signal.aborted || pauseRequestedRef.current ||
        generationError?.code === "AI_GENERATION_CANCELLED" ||
        generationError?.name === "AbortError";
      if (project && cancelled) {
        await recordGenerationCancellation({ project }).catch(() => {});
        toast.message("Generation paused. Your saved files are ready to resume.");
        navigate({ to: "/workspace/$projectId", params: { projectId: project.id } });
        return;
      }
      if (project) {
        await recordGenerationFailure({
          project,
          providerKey: "auto",
          durationMs: Date.now() - startedAt,
          error: generationError,
        }).catch(() => {});
      }
      setError(generationError?.message ?? "Generation failed. Try again.");
    } finally {
      generationAbortRef.current = null;
      setJobId("");
      setCanceling(false);
      setGenerating(false);
    }
  };

  const handleCancelGeneration = async () => {
    if (!jobId || !generationAbortRef.current || canceling) return;
    setCanceling(true);
    try {
      const result = await cancelGenerationJob({ data: { jobId } });
      pauseRequestedRef.current = true;
      if (result.active) generationAbortRef.current.abort();
    } catch (cancelError) {
      setCanceling(false);
      toast.error(cancelError?.message ?? "Could not pause generation. It is still running.");
    }
  };

  const handleGenerate = async () => {
    setError("");
    setPlan(null);
    setEstimate(null);
    setQuestions(null);
    setQuestionAnswers({});
    if (form.idea.trim().length < 20) {
      setError("Describe the project in at least a couple of sentences so the engine has something to build.");
      return;
    }
    if (form.mode === "custom" && !tags.length && !form.custom_stack.trim()) {
      setError("Add at least one technology, or describe your stack in the custom notes field.");
      return;
    }

    setGenerating(true);
    setProgress({
      phase: "planning",
      message: form.generationMode === "plan" ? "Thinking of the most useful questions…" : "Designing your architecture and file plan…",
      percent: 6,
    });
    try {
      const stack = stackBrief({ ...form, stack_label: stackLabel });
      if (form.generationMode === "plan") {
        const result = await askProjectQuestions({
          data: { idea: form.idea.trim(), stack, providerKey: "auto" },
        });
        if (!result?.questions?.length) {
          throw new Error("The AI could not identify useful clarification questions. Please try again.");
        }
        setQuestions(result.questions);
        notifyAudioNotification("attention");
        setProgress(null);
        return;
      }

      const result = await planProject({
        data: {
          idea: form.idea.trim(),
          name: form.name.trim() || deriveName(form.idea),
          stack,
          generationMode: "auto",
          providerKey: "auto",
        },
      });
      if (!result?.plan?.files?.length) {
        throw new Error("The AI did not return a usable file plan. Please refine your description and try again.");
      }
      if (!result.usageKey) throw new Error("The server did not issue a generation session. Please try again.");
      setEstimate(result.estimate ?? null);
      await startGeneration(result.plan, result.usageKey, true);
    } catch (planningError) {
      setError(planningError?.message ?? "Planning failed. Please try again.");
    } finally {
      setGenerating(false);
    }
  };

  const handleBuildPlan = async () => {
    if (!questions?.length || generating) return;
    setError("");
    setPlan(null);
    setEstimate(null);
    setGenerating(true);
    setProgress({ phase: "planning", message: "Using your answers to prepare the project plan…", percent: 10 });
    try {
      const stack = stackBrief({ ...form, stack_label: stackLabel });
      const answers = questions.map((question) => ({
        question: question.question,
        answer: questionAnswers[question.id]?.trim() || "No preference; choose a sensible default.",
      }));
      const result = await planProject({
        data: {
          idea: form.idea.trim(),
          name: form.name.trim() || deriveName(form.idea),
          stack,
          generationMode: "plan",
          answers,
          providerKey: "auto",
        },
      });
      if (!result?.plan?.files?.length) {
        throw new Error("The AI did not return a usable project plan. Please review your answers and try again.");
      }
      if (!result.usageKey) throw new Error("The server did not issue a generation session. Please create the plan again.");
      setUsageKey(result.usageKey);
      setPlan(result.plan);
      notifyAudioNotification("attention");
      setEstimate(result.estimate ?? null);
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

  const handleApprove = () => startGeneration(plan, usageKey, false);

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

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-5">
          <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
            <h2 className="text-[14px] font-medium text-foreground">Generation mode</h2>
            <p className="mt-1 text-[12px] text-muted-foreground">Choose how the AI should approach your project. Technology stack selection is separate.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => patch({ generationMode: "auto" })}
                aria-pressed={form.generationMode === "auto"}
                className={`rounded-md border p-3 text-left transition-colors ${form.generationMode === "auto" ? "border-primary/60 bg-primary/5" : "border-border hover:border-primary/30"}`}
              >
                <span className="text-[13px] font-semibold text-foreground">Auto</span>
                <span className="mt-1 block text-[11px] leading-5 text-muted-foreground">Give the AI your idea. It makes sensible decisions and generates the complete project without follow-up questions or approval pauses.</span>
              </button>
              <button
                type="button"
                onClick={() => patch({ generationMode: "plan" })}
                aria-pressed={form.generationMode === "plan"}
                className={`rounded-md border p-3 text-left transition-colors ${form.generationMode === "plan" ? "border-primary/60 bg-primary/5" : "border-border hover:border-primary/30"}`}
              >
                <span className="text-[13px] font-semibold text-foreground">Plan</span>
                <span className="mt-1 block text-[11px] leading-5 text-muted-foreground">The AI asks questions first, uses your answers to prepare a plan, then waits for you to approve it before generating.</span>
              </button>
            </div>
          </section>
          <IdeaInput value={form.idea} onChange={(idea) => patch({ idea })} />
          <StackSelector form={form} onChange={patch} />
          {questions && (
            <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
              <h2 className="text-[14px] font-medium text-foreground">A few questions before the plan</h2>
              <p className="mt-1 text-[12px] text-muted-foreground">Answer what matters. You can leave any answer blank and the AI will choose a sensible default. This question step is metered separately from the project plan and generation.</p>
              <div className="mt-3 space-y-4">
                {questions.map((question, index) => (
                  <label key={question.id} className="block">
                    <span className="text-[12.5px] font-medium text-foreground">{index + 1}. {question.question}</span>
                    {question.context && <span className="mt-0.5 block text-[11px] text-muted-foreground">{question.context}</span>}
                    {question.suggested_answers?.length > 0 && (
                      <span className="mt-1 block text-[10.5px] text-muted-foreground">Suggestions: {question.suggested_answers.join(" · ")}</span>
                    )}
                    <Textarea
                      value={questionAnswers[question.id] ?? ""}
                      onChange={(event) => updateQuestionAnswer(question.id, event.target.value)}
                      rows={2}
                      placeholder="Your answer (optional)"
                      className="mt-1.5 resize-y rounded-md border-border bg-background/60 px-2.5 py-2 pr-10 text-[12px] leading-5 text-foreground placeholder:text-muted-foreground/60 focus:border-primary/50 focus:outline-none"
                    />
                  </label>
                ))}
              </div>
            </section>
          )}

          <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
            <h2 className="text-[14px] font-medium text-foreground">Additional configuration</h2>
            <p className="mt-1 text-[12px] text-muted-foreground">All optional — the engine fills gaps and explains its assumptions.</p>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="font-mono text-[10.5px] text-muted-foreground">Project name</span>
                <Input
                  value={form.name}
                  onChange={(event) => patch({ name: event.target.value })}
                  placeholder={deriveName(form.idea || "Untitled project")}
                  className="mt-1 h-9 rounded-md border-border bg-background/60 px-2.5 pr-10 text-[12.5px] text-foreground placeholder:text-muted-foreground/60 focus:border-primary/50 focus:outline-none"
                />
              </label>

              <label className="block">
                <span className="font-mono text-[10.5px] text-muted-foreground">Application type</span>
                <Select value={form.app_type} onValueChange={(value) => patch({ app_type: value })}>
                  <SelectTrigger className="mt-1 h-9 text-[12.5px]">
                    <SelectValue placeholder="Choose a type" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Auto-detect" className="text-[12.5px]">Auto-detect from the idea</SelectItem>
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
                <Input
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
                <p className="mt-2 font-mono text-[10.5px] text-foreground">{plan.files.length} planned files</p>
                {estimate && (
                  <div className="mt-2 space-y-1 text-[11px] text-muted-foreground">
                    <p>Estimated generation: {estimate.estimatedTotalTokens.toLocaleString()} tokens</p>
                    <p>{estimate.estimatedInputTokens.toLocaleString()} input / {estimate.estimatedOutputTokens.toLocaleString()} output tokens</p>
                    <p>{estimate.estimatedMessageCredits == null ? "Estimated message credits unavailable" : `${estimate.estimatedMessageCredits.toFixed(1)} estimated message credits for this generation (including planning)`}</p>
                    <p>{estimate.estimatedCostUsd == null ? "Provider cost unavailable" : `Estimated provider cost: ${estimate.estimatedCostUsd.toFixed(4)}`}</p>
                    <p>Approximate; retries and provider usage may vary.</p>
                  </div>
                )}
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
              onClick={plan ? handleApprove : questions ? handleBuildPlan : handleGenerate}
              disabled={generating}
              className="mt-3 inline-flex h-10 w-full items-center justify-center gap-2 rounded-md bg-primary text-[13px] font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {generating ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {generating ? "Working…" : plan ? "Approve plan & generate" : questions ? "Create plan from answers" : form.generationMode === "plan" ? "Ask questions first" : "Generate automatically"}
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
              {form.generationMode === "auto" ? "automatic generation · no follow-up questions or approval pauses" : "questions → proposed plan → your approval → generation"} · stack selection stays separate
            </p>
          </div>

          {generating && <GenerationProgress progress={progress} error={error} onCancel={createdId && progress?.phase === "files" ? handleCancelGeneration : undefined} canceling={canceling} estimate={estimate} />}

          {!generating && (
            <div className="rounded-lg border border-border bg-card p-4">
              <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">what happens</p>
              <ol className="mt-2 space-y-1.5 text-[11.5px] leading-5 text-muted-foreground">
                {form.generationMode === "auto" ? (
                  <>
                    <li>1 · your idea and selected stack are analysed</li>
                    <li>2 · the AI makes sensible assumptions</li>
                    <li>3 · the complete project is generated automatically</li>
                    <li>4 · the workspace opens for editing and export</li>
                  </>
                ) : (
                  <>
                    <li>1 · the AI asks relevant project questions</li>
                    <li>2 · your answers shape the architecture and file plan</li>
                    <li>3 · you review and approve the proposed plan</li>
                    <li>4 · the project is generated in your chosen stack</li>
                  </>
                )}
              </ol>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}