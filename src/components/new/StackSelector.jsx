import { Check, Layers, PencilRuler, Sparkles } from "lucide-react";
import { CUSTOM_STACK_FIELDS, STACK_PRESETS } from "@/lib/stackPreset";
import { cn } from "@/lib/utils";

export default function StackSelector({ form, onChange }) {
  return (
    <section className="rounded-lg border border-border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[14px] font-medium text-foreground">Technology stack</h2>
        <div className="flex rounded-md border border-border bg-background/60 p-0.5">
          <button
            type="button"
            onClick={() => onChange({ mode: "auto" })}
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-2 py-1 font-mono text-[10.5px]",
              form.mode === "auto" ? "bg-secondary text-foreground" : "text-muted-foreground",
            )}
          >
            <Sparkles className="h-3 w-3" /> Auto
          </button>
          <button
            type="button"
            onClick={() => onChange({ mode: "preset" })}
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-2 py-1 font-mono text-[10.5px]",
              form.mode === "preset" ? "bg-secondary text-foreground" : "text-muted-foreground",
            )}
          >
            <Layers className="h-3 w-3" /> Preset
          </button>
          <button
            type="button"
            onClick={() => onChange({ mode: "custom" })}
            className={cn(
              "inline-flex items-center gap-1.5 rounded px-2 py-1 font-mono text-[10.5px]",
              form.mode === "custom" ? "bg-secondary text-foreground" : "text-muted-foreground",
            )}
          >
            <PencilRuler className="h-3 w-3" /> Custom
          </button>
        </div>
      </div>

      <p className="mt-1 text-[12px] text-muted-foreground">
        {form.mode === "auto"
          ? "Let the planner choose a compatible stack from your project brief. You will review its decision before generation."
          : form.mode === "preset"
            ? "Pick a starting template — you can still adjust every detail below."
            : "Describe any stack you want. Leave a field blank if it doesn't apply."}
      </p>

      {form.mode === "auto" && (
        <div className="mt-3 rounded-md border border-primary/20 bg-primary/5 p-3">
          <p className="text-[12px] font-medium text-foreground">Automatic stack selection</p>
          <p className="mt-1 text-[11px] leading-5 text-muted-foreground">The architecture planner will choose the language, framework, frontend, backend, database and supporting tools that best fit your idea.</p>
        </div>
      )}

      {form.mode === "preset" && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {STACK_PRESETS.map((preset) => {
            const active = form.presetKey === preset.key;
            return (
              <button
                key={preset.key}
                type="button"
                onClick={() => onChange({ presetKey: preset.key, ...presetSelection(preset) })}
                className={cn(
                  "relative rounded-md border p-2.5 text-left transition-colors",
                  active
                    ? "border-primary/60 bg-primary/5"
                    : "border-border hover:border-primary/30 hover:bg-secondary/40",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-[12.5px] font-medium text-foreground">{preset.label}</p>
                  {active && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {preset.tags.map((tag) => (
                    <span
                      key={tag}
                      className="rounded border border-border bg-background/60 px-1 py-0.5 font-mono text-[9.5px] text-muted-foreground"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
                <p className="mt-1.5 font-mono text-[10px] text-muted-foreground/80">{preset.note}</p>
              </button>
            );
          })}
        </div>
      )}

      {form.mode !== "auto" && <div className="mt-4 border-t border-border pt-3">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">stack details</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          {CUSTOM_STACK_FIELDS.map((field) => (
            <label key={field.key} className="block">
              <span className="font-mono text-[10.5px] text-muted-foreground">{field.label}</span>
              <input
                value={form[field.key] ?? ""}
                onChange={(event) => onChange({ [field.key]: event.target.value })}
                placeholder={field.placeholder}
                className="mt-1 h-9 w-full rounded-md border border-border bg-background/60 px-2.5 text-[12.5px] text-foreground placeholder:text-muted-foreground/60 focus:border-primary/50 focus:outline-none"
              />
            </label>
          ))}
        </div>

        <label className="mt-2 block">
          <span className="font-mono text-[10.5px] text-muted-foreground">
            Custom architecture notes (any stack, described in your own words)
          </span>
          <textarea
            value={form.custom_stack}
            onChange={(event) => onChange({ custom_stack: event.target.value })}
            rows={3}
            placeholder="e.g. Elixir Phoenix backend with LiveView, Postgres, deployed with Docker behind Caddy"
            className="mt-1 w-full resize-y rounded-md border border-border bg-background/60 px-2.5 py-2 text-[12.5px] leading-5 text-foreground placeholder:text-muted-foreground/60 focus:border-primary/50 focus:outline-none"
          />
        </label>
      </div>}
    </section>
  );
}

export function presetSelection(preset) {
  return {
    language: preset.language,
    framework: preset.framework,
    frontend: preset.frontend,
    backend: preset.backend,
    database: preset.database,
    styling: preset.styling,
    app_type: preset.appType,
  };
}