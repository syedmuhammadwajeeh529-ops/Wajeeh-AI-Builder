import { useState } from "react";
import { toast } from "sonner";
import { generateProjectContent, persistGeneration, recordGenerationFailure } from "@/lib/generation";
import { notifyAudioNotification } from "@/lib/audioNotifications";

// A checkpoint is stored on the project and completed files are stored as
// ProjectFile records. Resume is explicit so opening a workspace never spends
// credits or starts an AI request by itself.
export default function ResumeGeneration({ project, onComplete }) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");
  const checkpoint = project.generation_checkpoint;
  if (project.status === "generated" || !checkpoint?.plan?.files?.length || !checkpoint.usageKey) return null;

  const resume = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { files } = await generateProjectContent({
        project, plan: checkpoint.plan, usageKey: checkpoint.usageKey,
        providerKey: checkpoint.providerKey || "auto",
        model: checkpoint.model, checkpoint: true, onProgress: setProgress,
      });
      await persistGeneration({
        project, plan: checkpoint.plan, files,
        providerKey: checkpoint.providerKey || "auto", model: checkpoint.model,
        startedAt: checkpoint.startedAt,
        durationMs: Date.now() - checkpoint.startedAt, usageKey: checkpoint.usageKey, checkpoint: true,
      });
      notifyAudioNotification("complete");
      toast.success("Generation completed");
      await onComplete();
    } catch (err) {
      setError(err?.message || "Could not resume generation.");
      await recordGenerationFailure({
        project, providerKey: checkpoint.providerKey || "auto",
        durationMs: Date.now() - checkpoint.startedAt, error: err,
      }).catch(() => {});
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="border-b border-border bg-card px-3 py-2">
      <p className="text-sm font-medium">Generation checkpoint available</p>
      <p className="text-xs text-muted-foreground">Resume from saved files. Your generation session stays available for up to 7 days.</p>
      <button type="button" disabled={busy} onClick={resume}
        className="mt-2 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground disabled:opacity-60">
        {busy ? "Resuming…" : "Resume generation"}
      </button>
      {busy && progress && <p className="mt-1 text-xs text-muted-foreground">{progress.message}</p>}
      {error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
    </section>
  );
}
