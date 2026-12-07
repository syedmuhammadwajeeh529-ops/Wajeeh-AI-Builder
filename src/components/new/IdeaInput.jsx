import { Lightbulb } from "lucide-react";
import VoiceButton from "@/components/voice/VoiceButton";

const EXAMPLES = [
  "Build a Morse code learning application with three courses, lessons, quizzes, XP, streaks, user accounts and leaderboards.",
  "A Flask API that tracks gym workouts per user with JWT auth, PostgreSQL and a small HTML dashboard.",
  "A Java Spring Boot inventory service with REST endpoints, MySQL storage and stock alerts.",
];

export default function IdeaInput({ value, onChange }) {
  return (
    <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[14px] font-medium text-foreground">Project idea</h2>
        <div className="flex items-center gap-2">
          <VoiceButton
            onTranscript={(text) => onChange(value.trim() ? `${value.trim()} ${text}` : text)}
          />
          <span className="font-mono text-[10.5px] text-muted-foreground">{value.trim().length} chars</span>
        </div>
      </div>
      <p className="mt-1 text-[12px] text-muted-foreground">
        Describe what the software does, who uses it and the features that matter. The more detail, the better the
        generated project.
      </p>

      <textarea
        value={value}
        onChange={(event) => onChange(event.target.value)}
        rows={10}
        placeholder="Describe your application in natural language…"
        className="mt-3 w-full resize-y rounded-md border border-border bg-background/60 px-3 py-2.5 text-[13px] leading-6 text-foreground placeholder:text-muted-foreground/70 focus:border-primary/50 focus:outline-none"
      />

      <div className="mt-3">
        <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
          <Lightbulb className="h-3 w-3" /> try an example
        </p>
        <div className="mt-1.5 space-y-1">
          {EXAMPLES.map((example) => (
            <button
              key={example}
              type="button"
              onClick={() => onChange(example)}
              className="block w-full truncate rounded border border-border px-2 py-1.5 text-left text-[11.5px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
            >
              {example}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}