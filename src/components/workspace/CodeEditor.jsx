import { useMemo, useRef } from "react";
import { highlight } from "@/lib/highlight";

export default function CodeEditor({ value = "", language = "plaintext", onChange, readOnly = false, fontSize = 13 }) {
  const textareaRef = useRef(null);
  const preRef = useRef(null);
  const gutterRef = useRef(null);

  const html = useMemo(() => highlight(value, language), [value, language]);
  const lineCount = useMemo(() => Math.max(1, value.split("\n").length), [value]);

  const syncScroll = () => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    if (preRef.current) {
      preRef.current.scrollTop = textarea.scrollTop;
      preRef.current.scrollLeft = textarea.scrollLeft;
    }
    if (gutterRef.current) gutterRef.current.scrollTop = textarea.scrollTop;
  };

  const handleKeyDown = (event) => {
    if (readOnly) return;
    if (event.key === "Tab") {
      event.preventDefault();
      const target = event.currentTarget;
      const start = target.selectionStart;
      const end = target.selectionEnd;
      onChange?.(`${value.slice(0, start)}  ${value.slice(end)}`);
      requestAnimationFrame(() => {
        target.selectionStart = start + 2;
        target.selectionEnd = start + 2;
      });
    }
  };

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden bg-background">
      <div
        ref={gutterRef}
        aria-hidden="true"
        className="w-12 shrink-0 select-none overflow-hidden border-r border-border bg-card/40 py-3 text-right font-mono text-muted-foreground/60"
        style={{ fontSize: `${fontSize}px`, lineHeight: "20px" }}
      >
        {Array.from({ length: lineCount }, (_, index) => (
          <div key={index} className="pr-2">
            {index + 1}
          </div>
        ))}
      </div>

      <div className="relative min-w-0 flex-1">
        <pre
          ref={preRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 overflow-hidden whitespace-pre px-3 py-3 font-mono text-foreground"
          style={{ fontSize: `${fontSize}px`, lineHeight: "20px", tabSize: 2 }}
          dangerouslySetInnerHTML={{ __html: `${html}\n` }}
        />
        <textarea
          ref={textareaRef}
          value={value}
          onChange={(event) => onChange?.(event.target.value)}
          onScroll={syncScroll}
          onKeyDown={handleKeyDown}
          readOnly={readOnly}
          spellCheck={false}
          wrap="off"
          aria-label="Code editor"
          className="absolute inset-0 h-full w-full resize-none overflow-auto whitespace-pre bg-transparent px-3 py-3 font-mono text-transparent caret-primary outline-none scrollbar-slim"
          style={{ fontSize: `${fontSize}px`, lineHeight: "20px", tabSize: 2 }}
        />
      </div>
    </div>
  );
}