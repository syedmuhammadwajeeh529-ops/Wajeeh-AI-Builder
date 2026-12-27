import { useEffect, useRef, useState } from "react";
import { Bot, FileText, Loader2, Paperclip, Send, Sparkles, User, X } from "lucide-react";
import ChangeReview from "@/components/workspace/ChangeReview";
import VoiceButton from "@/components/voice/VoiceButton";
import { getProvider } from "@/lib/ai/providers";

const SUGGESTIONS = [
  "Add user authentication with a login page",
  "Remove the unused example files",
  "Add a settings page and link it in the navigation",
  "Explain how this project is structured",
];

export default function AiAssistant({
  project,
  messages,
  onSend,
  sending,
  pending,
  onAccept,
  onReject,
  applying,
  activePath,
}) {
  const [value, setValue] = useState("");
  const [attachments, setAttachments] = useState([]);
  const scrollRef = useRef(null);
  const fileInputRef = useRef(null);
  const provider = getProvider(project?.ai_provider);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages.length, sending, pending]);

  const submit = async () => {
    const text = value.trim();
    if ((!text && !attachments.length) || sending) return;
    const sent = await onSend(text, attachments);
    if (sent === false) return;
    setValue("");
    setAttachments([]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const formatBytes = (bytes) => {
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-card/20">
      <div className="border-b border-border px-3 py-2.5">
        <p className="flex items-center gap-1.5 text-[12.5px] font-medium text-foreground">
          <Bot className="h-3.5 w-3.5 text-primary" /> AI assistant
        </p>
        <p className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
          {provider.name} · {project?.ai_model || "automatic"}
          {activePath ? ` · ${activePath.split("/").pop()}` : ""}
        </p>
      </div>

      <div ref={scrollRef} className="min-h-0 flex-1 space-y-2.5 overflow-auto p-3 scrollbar-slim">
        {messages.length === 0 && !sending && (
          <div className="rounded-md border border-dashed border-border p-3">
            <p className="flex items-center gap-1.5 text-[12px] text-foreground">
              <Sparkles className="h-3.5 w-3.5 text-primary" /> Modify this project
            </p>
            <p className="mt-1 text-[11.5px] leading-5 text-muted-foreground">
              The assistant sees the project structure and edits the right files. You review every change before it is
              applied.
            </p>
            <div className="mt-2.5 space-y-1">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => setValue(suggestion)}
                  className="block w-full rounded border border-border px-2 py-1.5 text-left font-mono text-[10.5px] text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((message) => {
          const isUser = message.role === "user";
          let changes = [];
          let messageAttachments = [];
          if (message.attachments) {
            try { messageAttachments = Array.isArray(message.attachments) ? message.attachments : JSON.parse(message.attachments); }
            catch { messageAttachments = []; }
          }
          if (message.changes) {
            try {
              changes = JSON.parse(message.changes);
            } catch {
              changes = [];
            }
          }
          const isPending = pending?.messageId === message.id;
          return (
            <div key={message.id} className="space-y-1">
              <div className="flex items-center gap-1.5 font-mono text-[10px] text-muted-foreground">
                {isUser ? <User className="h-3 w-3" /> : <Bot className="h-3 w-3 text-primary" />}
                {isUser ? "you" : "assistant"}
                {message.status === "applied" && <span className="text-success">· applied</span>}
                {message.status === "rejected" && <span>· discarded</span>}
                {message.status === "failed" && <span className="text-destructive">· failed</span>}
              </div>
              <div
                className={
                  isUser
                    ? "rounded-md rounded-tl-sm border border-border bg-secondary/70 px-2.5 py-2 text-[12px] leading-5 text-foreground"
                    : "rounded-md rounded-tl-sm border border-border bg-background/60 px-2.5 py-2 text-[12px] leading-5 text-muted-foreground whitespace-pre-wrap"
                }
              >
                {message.content}
              </div>
              {messageAttachments.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {messageAttachments.map((file) => (
                    <a key={file.id} href={"/api/uploads/" + encodeURIComponent(file.id)} className="inline-flex max-w-full items-center gap-1.5 rounded border border-border bg-background/60 px-2 py-1 text-[10.5px] text-muted-foreground hover:text-foreground" title={file.name}>
                      <FileText className="h-3 w-3 shrink-0" />
                      <span className="max-w-[150px] truncate">{file.name}</span>
                      <span className="shrink-0 font-mono">{formatBytes(file.size || 0)}</span>
                    </a>
                  ))}
                </div>
              )}
              {!isUser && isPending && changes.length > 0 && (
                <ChangeReview
                  reply={message.content}
                  changes={changes}
                  onAccept={onAccept}
                  onReject={onReject}
                  applying={applying}
                />
              )}
              {!isUser && !isPending && changes.length > 0 && message.status !== "pending_review" && (
                <p className="font-mono text-[10px] text-muted-foreground">
                  {changes.length} file{changes.length === 1 ? "" : "s"} ·{" "}
                  {changes.map((change) => change.path).join(", ").slice(0, 80)}
                </p>
              )}
            </div>
          );
        })}

        {sending && (
          <div className="flex items-center gap-2 rounded-md border border-border bg-background/60 px-2.5 py-2 font-mono text-[11px] text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
            reading the project and planning changes…
          </div>
        )}
      </div>

      <div className="border-t border-border p-2.5">
        <div className="rounded-md border border-border bg-background/60 focus-within:border-primary/50">
          <input ref={fileInputRef} type="file" multiple className="hidden" onChange={(event) => {
            const selected = Array.from(event.target.files || []);
            if (selected.length) setAttachments((previous) => [...previous, ...selected]);
            event.target.value = "";
          }} />
          <textarea
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submit();
              }
            }}
            rows={2}
            placeholder="Ask for a change… (Enter to send)"
            className="w-full resize-none bg-transparent px-2.5 py-2 text-[12.5px] text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
          />
          {attachments.length > 0 && (
            <div className="flex max-h-24 flex-wrap gap-1.5 overflow-auto border-t border-border/70 px-2 py-2">
              {attachments.map((file, index) => (
                <span key={index} className="inline-flex max-w-full items-center gap-1 rounded bg-secondary/70 px-1.5 py-1 text-[10px] text-foreground">
                  <FileText className="h-3 w-3 shrink-0" />
                  <span className="max-w-[130px] truncate">{file.name}</span>
                  <span className="font-mono text-muted-foreground">{formatBytes(file.size)}</span>
                  <button type="button" disabled={sending} onClick={() => setAttachments((previous) => previous.filter((_, itemIndex) => itemIndex !== index))} aria-label={"Remove " + file.name}><X className="h-3 w-3" /></button>
                </span>
              ))}
              <span className="self-center font-mono text-[9px] text-muted-foreground">No per-message file count limit</span>
            </div>
          )}
          <div className="flex items-center justify-between border-t border-border/70 px-2 py-1.5">
            <span className="font-mono text-[9.5px] text-muted-foreground">review before apply</span>
            <div className="flex items-center gap-1.5">
              <button type="button" onClick={() => fileInputRef.current?.click()} disabled={sending} aria-label="Attach files" title="Attach files" className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[10.5px] text-muted-foreground hover:text-foreground disabled:opacity-50">
                <Paperclip className="h-3 w-3" /> Attach
              </button>
              <VoiceButton
                disabled={sending}
                onTranscript={(text) => setValue((previous) => (previous.trim() ? `${previous.trim()} ${text}` : text))}
              />
              <button
                type="button"
                onClick={submit}
                disabled={(!value.trim() && !attachments.length) || sending}
                className="inline-flex h-7 items-center gap-1 rounded bg-primary px-2.5 text-[11px] font-medium text-primary-foreground disabled:opacity-50"
              >
                {sending ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}
                Send
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}