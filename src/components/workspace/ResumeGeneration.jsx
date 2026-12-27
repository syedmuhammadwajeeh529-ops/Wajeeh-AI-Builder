import { useRef, useState } from "react";
import { toast } from "sonner";
import { generateProjectContent, persistGeneration, recordGenerationFailure, recordGenerationCancellation } from "@/lib/generation";
import { notifyAudioNotification } from "@/lib/audioNotifications";
import { appData } from "@/api/appData";
import { cancelGenerationJob } from "@/lib/ai-fns";

// A checkpoint is stored on the project and completed files are stored as
// ProjectFile records. Resume is explicit so opening a workspace never spends
// credits or starts an AI request by itself.
export default function ResumeGeneration({ project, onComplete }) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");
  const [activeJobId, setActiveJobId] = useState("");
  const [canceling, setCanceling] = useState(false);
  const abortRef = useRef(null);
  const pauseRequestedRef = useRef(false);
  const checkpoint = project.generation_checkpoint;
  if (project.status === "generated" || !checkpoint?.plan?.files?.length || !checkpoint.usageKey) return null;

  const resume = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    const jobId = crypto.randomUUID();
    const startedAt = Date.now();
    const abortController = new AbortController();
    abortRef.current = abortController;
    pauseRequestedRef.current = false;
    setActiveJobId(jobId);
    try {
      await appData.entities.Project.update(project.id, {
        status: "generating",
        generation_checkpoint: { ...checkpoint, jobId, startedAt, pausedAt: null },
      });
      const { files } = await generateProjectContent({
        project, plan: checkpoint.plan, usageKey: checkpoint.usageKey,
        providerKey: checkpoint.providerKey || "auto",
        model: checkpoint.model, jobId, signal: abortController.signal,
        shouldPause: () => pauseRequestedRef.current,
        checkpoint: true, onProgress: setProgress,
      });
      setProgress({ phase: "saving", message: "Saving your completed project…", percent: 94 });
      await persistGeneration({
        project, plan: checkpoint.plan, files,
        providerKey: checkpoint.providerKey || "auto", model: checkpoint.model,
        startedAt,
        durationMs: Date.now() - startedAt, usageKey: checkpoint.usageKey,
        signal: abortController.signal,
        shouldPause: () => pauseRequestedRef.current, checkpoint: true,
      });
      notifyAudioNotification("complete");
      toast.success("Generation completed");
      await onComplete();
    } catch (err) {
      const cancelled = abortController.signal.aborted || pauseRequestedRef.current ||
        err?.code === "AI_GENERATION_CANCELLED" ||
        err?.name === "AbortError";
      if (cancelled) {
        await recordGenerationCancellation({ project }).catch(() => {});
        toast.message("Generation paused. Your saved files are ready to resume.");
      } else {
        setError(err?.message || "Could not resume generation.");
        await recordGenerationFailure({
          project, providerKey: checkpoint.providerKey || "auto",
          durationMs: Date.now() - startedAt, error: err,
        }).catch(() => {});
      }
    } finally {
      abortRef.current = null;
      setActiveJobId("");
      setCanceling(false);
      setBusy(false);
    }
  };

  const pause = async () => {
    if (!activeJobId || !abortRef.current || canceling) return;
    setCanceling(true);
    try {
      const result = await cancelGenerationJob({ data: { jobId: activeJobId } });
      pauseRequestedRef.current = true;
      if (result.active) abortRef.current.abort();
    } catch (cancelError) {
      setCanceling(false);
      setError(cancelError?.message || "Could not pause generation. It is still running.");
    }
  };

  return (
    <section className="border-b border-border bg-card px-3 py-2">
      <p className="text-sm font-medium">Generation checkpoint available</p>
      <p className="text-xs text-muted-foreground">Resume from saved files. Your generation session stays available for up to 7 days.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={resume}
          className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-60">
          {busy ? "Resuming…" : "Resume generation"}
        </button>
        {busy && progress?.phase === "files" && (
          <button type="button" disabled={canceling} onClick={pause}
            className="rounded-md border border-border px-3 py-1.5 text-sm text-muted-foreground disabled:opacity-60">
            {canceling ? "Pausing…" : "Pause generation"}
          </button>
        )}
      </div>
      {busy && progress && <p className="mt-1 text-xs text-muted-foreground">{progress.message}</p>}
      {error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
    </section>
  );
}
