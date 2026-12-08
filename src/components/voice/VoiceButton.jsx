import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";
import { toast } from "sonner";

const MAX_SECONDS = 60;
const clock = (total) => `0:${String(total).padStart(2, "0")}`;

export default function VoiceButton({ onTranscript, disabled }) {
  const [state, setState] = useState("idle");
  const [seconds, setSeconds] = useState(0);
  const recognitionRef = useRef(null);
  const timerRef = useRef(null);
  const transcriptRef = useRef("");
  const mountedRef = useRef(true);
  const failedRef = useRef(false);

  const clearTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearTimer();
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      if (recognition) {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        try {
          recognition.abort();
        } catch {
          // The browser may already have ended the recognition session.
        }
      }
    };
  }, []);

  const stop = () => {
    clearTimer();
    try {
      recognitionRef.current?.stop();
    } catch {
      if (mountedRef.current) setState("idle");
    }
  };

  const start = () => {
    if (state !== "idle" || disabled) return;
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      toast.error("Speech recognition is not supported in this browser. Type your message instead.");
      return;
    }

    let recognition;
    try {
      recognition = new Recognition();
      recognition.lang = navigator.language || "en-US";
      recognition.continuous = true;
      recognition.interimResults = false;
      recognition.maxAlternatives = 1;
    } catch {
      toast.error("Voice input could not start in this browser.");
      return;
    }

    transcriptRef.current = "";
    failedRef.current = false;
    recognitionRef.current = recognition;

    recognition.onresult = (event) => {
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        if (result.isFinal && result[0]?.transcript) {
          transcriptRef.current += ` ${result[0].transcript.trim()}`;
        }
      }
    };

    recognition.onerror = (event) => {
      failedRef.current = true;
      const message = event.error === "not-allowed"
        ? "Microphone access was blocked. Allow it for this site, or type instead."
        : event.error === "no-speech"
          ? "No speech was detected. Try again and speak clearly."
          : "Voice input stopped unexpectedly. Please try again.";
      if (mountedRef.current) toast.error(message);
    };

    recognition.onend = () => {
      clearTimer();
      recognitionRef.current = null;
      if (!mountedRef.current) return;
      setState("idle");
      setSeconds(0);
      const transcript = transcriptRef.current.replace(/\\s+/g, " ").trim().slice(0, 4000);
      if (!failedRef.current && transcript) onTranscript?.(transcript);
      else if (!failedRef.current && !transcript) toast.error("Nothing was recognised. Try again.");
    };

    try {
      recognition.start();
      setSeconds(0);
      setState("listening");
      timerRef.current = setInterval(() => {
        setSeconds((previous) => {
          const next = previous + 1;
          if (next >= MAX_SECONDS) stop();
          return Math.min(next, MAX_SECONDS);
        });
      }, 1000);
    } catch {
      recognitionRef.current = null;
      clearTimer();
      toast.error("Voice input could not start. Check your microphone permission.");
    }
  };

  if (state === "listening") {
    return (
      <button
        type="button"
        onClick={stop}
        aria-label="Stop voice input"
        className="inline-flex h-7 items-center gap-1.5 rounded border border-destructive/40 bg-destructive/10 px-2 font-mono text-[10.5px] text-destructive"
      >
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-destructive" />
        {clock(seconds)}
        <Square className="h-2.5 w-2.5" />
      </button>
    );
  }

  if (state === "transcribing") {
    return (
      <span className="inline-flex h-7 items-center gap-1.5 rounded border border-border px-2 font-mono text-[10.5px] text-muted-foreground">
        <Loader2 className="h-3 w-3 animate-spin text-primary" />
        processing
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={start}
      disabled={disabled}
      aria-label="Start voice input"
      title="Speak your message"
      className="inline-flex h-7 w-7 items-center justify-center rounded border border-border text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground disabled:opacity-50"
    >
      <Mic className="h-3.5 w-3.5" />
    </button>
  );
}
