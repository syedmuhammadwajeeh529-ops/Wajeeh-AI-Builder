import { X, Save, Loader2 } from "lucide-react";
import CodeEditor from "@/components/workspace/CodeEditor";
import { languageLabel } from "@/lib/languages";
import { cn } from "@/lib/utils";
import { baseName } from "@/lib/tree";

export default function EditorPane({ tabs, activePath, files, drafts, onSelect, onClose, onChange, onSave, saving, fontSize }) {
  const byPath = new Map(files.map((file) => [file.path, file]));
  const activeFile = activePath ? byPath.get(activePath) : null;
  const value = activePath ? (drafts[activePath] ?? activeFile?.content ?? "") : "";
  const dirty = activePath ? drafts[activePath] !== undefined && drafts[activePath] !== (activeFile?.content ?? "") : false;
  const lineCount = value ? value.split("\n").length : 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-stretch overflow-x-auto border-b border-border bg-card/30 scrollbar-slim">
        {tabs.length === 0 && (
          <div className="px-3 py-2 font-mono text-[11px] text-muted-foreground">No file open</div>
        )}
        {tabs.map((path) => {
          const isActive = path === activePath;
          const isDirty = drafts[path] !== undefined && drafts[path] !== (byPath.get(path)?.content ?? "");
          return (
            <div
              key={path}
              className={cn(
                "group relative flex shrink-0 items-center gap-1.5 border-r border-border px-3 py-2 font-mono text-[11px]",
                isActive ? "bg-background text-foreground" : "text-muted-foreground hover:bg-secondary/40",
              )}
            >
              {isActive && <span className="absolute inset-x-0 top-0 h-[2px] bg-primary" />}
              <button type="button" onClick={() => onSelect(path)} className="max-w-[180px] truncate">
                {baseName(path)}
              </button>
              {isDirty && <span className="h-1.5 w-1.5 rounded-full bg-primary" />}
              <button
                type="button"
                aria-label={`Close ${path}`}
                onClick={() => onClose(path)}
                className="grid h-4 w-4 place-items-center rounded text-muted-foreground opacity-0 hover:bg-secondary group-hover:opacity-100"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </div>

      {activeFile ? (
        <>
          <CodeEditor
            value={value}
            language={activeFile.language}
            onChange={(next) => onChange(activePath, next)}
            fontSize={fontSize}
          />
          <div className="flex items-center justify-between border-t border-border bg-card/40 px-3 py-1.5 font-mono text-[10.5px] text-muted-foreground">
            <div className="flex items-center gap-3">
              <span>{languageLabel(activeFile.language)}</span>
              <span className="hidden sm:inline">{lineCount} lines</span>
              <span className="hidden truncate sm:inline">{activePath}</span>
            </div>
            <div className="flex items-center gap-2">
              <span className={dirty ? "text-primary" : ""}>{dirty ? "unsaved" : "saved"}</span>
              <button
                type="button"
                onClick={onSave}
                disabled={!dirty || saving}
                className="inline-flex h-6 items-center gap-1 rounded border border-border px-2 text-[10.5px] text-foreground transition-colors hover:bg-secondary disabled:opacity-40"
              >
                {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Save className="h-3 w-3" />}
                Save
              </button>
            </div>
          </div>
        </>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center">
          <p className="font-mono text-[12px] text-muted-foreground">Select a file in the explorer to start editing.</p>
        </div>
      )}
    </div>
  );
}