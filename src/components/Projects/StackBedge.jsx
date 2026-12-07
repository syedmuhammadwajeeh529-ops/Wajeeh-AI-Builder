import { cn } from "@/lib/utils";

const TONES = {
  cyan: "border-primary/30 bg-primary/10 text-primary",
  violet: "border-violet/30 bg-violet/10 text-violet",
  muted: "border-border bg-secondary/60 text-muted-foreground",
  success: "border-success/30 bg-success/10 text-success",
};

export default function StackBadge({ label, tone = "cyan", className }) {
  if (!label) return null;
  return (
    <span
      className={cn(
        "inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] leading-4",
        TONES[tone] ?? TONES.cyan,
        className,
      )}
    >
      {label}
    </span>
  );
}