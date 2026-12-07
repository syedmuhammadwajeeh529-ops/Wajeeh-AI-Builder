import { useEffect, useRef, useState } from "react";
import { Loader2, Mic, Square } from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { transcribeSpeech } from "@/lib/Voice_fns";

const MAX_SECONDS = 60;

const FORMATS = [
  { mime: "audio/webm;codecs=opus", ext: "webm" },
  { mime: "audio/webm", ext: "webm" },
  { mime: "audio/ogg;codecs=opus", ext: "ogg" },
  { mime: "audio/mp4", ext: "mp4" },
];

function pickFormat() {
  if (typeof window === "undefined" || typeof window.MediaRecorder === "undefined") return null;
  return FORMATS.find((format) => window.MediaRecorder.isTypeSupported?.(format.mime)) ?? null;
}

const clock = (total) => `0:${String(total).padStart(2, "0")}`;

export default function VoiceButton({ onTranscript, disabled }) {
  const [state, setState] = useState("idle");
  const [seconds, setSeconds] = useState(0);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const chunksRef = useRef([]);
  const timerRef = useRef(null);
  const secondsRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    };
  }, []);

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  };

  const transcribe = async (format) => {
    const chunks = chunksRef.current;
    chunksRef.current = [];
    stopTracks();
    recorderRef.current = null;

    const type = format.mime.split(";")[0];
    const blob = new Blob(chunks, { type });
    if (blob.size < 1200) {
      if (mountedRef.current) {
        setState("idle");
        setSeconds(0);
      }
      toast.error("That recording was too short — try again and speak clearly.");
      return;
    }

    try {
      const file = new File([blob], `voice-${Date.now()}.${format.ext}`, { type });
      const { file_uri } = await base44.integrations.Core.UploadPrivateFile({ file });
      const { text } = await transcribeSpeech({ data: { fileUri: file_uri } });
      if (!text) {
        toast.error("Nothing was recognised in that recording.");
        return;
      }
      onTranscript?.(text);
    } catch (error) {
      toast.error(error?.message ?? "Could not transcribe that recording.");
    } finally {
      if (mountedRef.current) {
        setState("idle");
        setSeconds(0);
      }
    }
  };

  const stop = () => {
    clearInterval(timerRef.current);
    timerRef.current = null;
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") return;
    setState("transcribing");
    recorder.stop();
  };

  const start = async () => {
    if (state !== "idle" || disabled) return;
    const format = pickFormat();
    if (!format) {
      toast.error("This browser can't record audio — type your message instead.");
      return;
    }

    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      toast.error("Microphone access was blocked. Allow it for this site, or type instead.");
      return;
    }

    streamRef.current = stream;
    const recorder = new window.MediaRecorder(stream, { mimeType: format.mime });
    chunksRef.current = [];
    recorder.ondataavailable = (event) => {
      if (event.data?.size) chunksRef.current.push(event.data);
    };
    recorder.onstop = () => transcribe(format);
    recorder.start();
    recorderRef.current = recorder;

    secondsRef.current = 0;
    setSeconds(0);
    setState("recording");
    timerRef.current = setInterval(() => {
      secondsRef.current += 1;
      setSeconds(secondsRef.current);
      if (secondsRef.current >= MAX_SECONDS) stop();
    }, 1000);
  };

  if (state === "recording") {
    return (
      <button
        type="button"
        onClick={stop}
        aria-label="Stop recording and transcribe"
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
        transcribing
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={start}
      disabled={disabled}
      aria-label="Record a voice message"
      title="Speak your message"
      className="inline-flex h-7 w-7 items-center justify-center rounded border border-border text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground disabled:opacity-50"
    >
      <Mic className="h-3.5 w-3.5" />
    </button>
  );
}