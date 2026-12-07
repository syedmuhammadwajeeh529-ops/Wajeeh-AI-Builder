import { useState } from "react";
import { Check, ChevronDown, FileMinus2, FilePenLine, FilePlus2, Loader2, X } from "lucide-react";
import { cn } from "@/lib/utils";

const ACTIONS = {
  create: { label: "created", icon: FilePlus2, cls: "border-success/30 bg-success/10 text-success" },
  update: { label: "modified", icon: FilePenLine, cls: "border-primary/30 bg-primary/10 text-primary" },
  delete: { label: "deleted", icon: FileMinus2, cls: "border-destructive/40 bg-destructive/10 text-destructive" },
};

export default function ChangeReview({ reply, changes, onAccept, onReject, applying }) {
  const [expanded, setExpanded] = useState(null);

  return (
    <div className="mt-2 overflow-hidden rounded-md border border-primary/30 bg-primary/5">
      <div className="flex items-center justify-between border-b border-primary/20 px-2.5 py-1.5">
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-primary">
          review · {changes.length} file{changes.length === 1 ? "" : "s"}
        </p>
      </div>

      <div className="max-h-56 overflow-auto scrollbar-slim">
        {changes.map((change) => {
          const meta = ACTIONS[change.action] ?? ACTIONS.update;
          const isOpen = expanded === change.path;
          return (
            <div key={`${change.action}-${change.path}`} className="border-b border-border/60 last:border-0">
              <button
                type="button"
                onClick={() => setExpanded(isOpen ? null : change.path)}
                className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left hover:bg-secondary/40"
              >
                <span className={cn("rounded border px-1 py-0.5 font-mono text-[9.5px]", meta.cls)}>{meta.label}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-foreground">{change.path}</span>
                <ChevronDown className={cn("h-3 w-3 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
              </button>
              {isOpen && change.action !== "delete" && (
                <pre className="max-h-40 overflow-auto whitespace-pre-wrap border-t border-border/60 bg-background/60 px-2.5 py-2 font-mono text-[10.5px] leading-4 text-muted-foreground scrollbar-slim">
                  {change.content?.split("\n").slice(0, 80).join("\n") || "(empty file)"}
                </pre>
              )}
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-end gap-1.5 border-t border-primary/20 px-2.5 py-2">
        <button
          type="button"
          onClick={onReject}
          disabled={applying}
          className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-50"
        >
          <X className="h-3 w-3" /> Discard
        </button>
        <button
          type="button"
          onClick={onAccept}
          disabled={applying}
          className="inline-flex h-7 items-center gap-1 rounded bg-primary px-2.5 text-[11px] font-medium text-primary-foreground disabled:opacity-60"
        >
          {applying ? <Loader2 className="h-3 w-3 animate-spin" /> : <Check className="h-3 w-3" />}
          Apply changes
        </button>
      </div>
      {reply ? <p className="sr-only">{reply}</p> : null}
    </div>
  );
}