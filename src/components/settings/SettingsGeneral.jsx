import { useState } from "react";
import { Loader2, Moon, Save, Sun, Volume2 } from "lucide-react";
import { toast } from "sonner";
import { authClient } from "@/api/authClient";
import { cn } from "@/lib/utils";
import { Switch } from "@/components/ui/switch";
import { playAudioNotification, unlockAudioNotifications } from "@/lib/audioNotifications";

const FONT_SIZES = [12, 13, 14, 16];

export default function SettingsGeneral({ user, onSaved }) {
  const preferences = user?.preferences ?? {};
  const [theme, setTheme] = useState(preferences.theme === "light" ? "light" : "dark");
  const [fontSize, setFontSize] = useState(preferences.editorFontSize ?? 13);
  const [audioNotifications, setAudioNotifications] = useState(preferences.audioNotifications !== false);
  const [saving, setSaving] = useState(false);

  const applyTheme = (next) => {
    setTheme(next);
    const root = document.documentElement;
    if (next === "light") root.classList.remove("dark");
    else root.classList.add("dark");
  };

  const save = async () => {
    setSaving(true);
    try {
      await authClient.updateMe({ preferences: { ...preferences, theme, editorFontSize: Number(fontSize), audioNotifications } });
      toast.success("Preferences saved");
      onSaved?.();
    } catch (error) {
      toast.error(error?.message ?? "Could not save your preferences");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section id="general" className="space-y-4 rounded-lg border border-border bg-card p-4 sm:p-5">
      <div>
        <h2 className="text-[14px] font-medium text-foreground">General</h2>
        <p className="mt-1 text-[12px] text-muted-foreground">Appearance and editor preferences.</p>
      </div>

      <div>
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">theme</p>
        <div className="mt-1.5 flex gap-2">
          {[
            { key: "dark", label: "Dark", icon: Moon },
            { key: "light", label: "Light", icon: Sun },
          ].map((option) => (
            <button
              key={option.key}
              type="button"
              onClick={() => applyTheme(option.key)}
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-md border px-3 text-[12px]",
                theme === option.key
                  ? "border-primary/50 bg-primary/10 text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              <option.icon className="h-3.5 w-3.5" />
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <div>
        <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground">editor font size</p>
        <div className="mt-1.5 flex gap-2">
          {FONT_SIZES.map((size) => (
            <button
              key={size}
              type="button"
              onClick={() => setFontSize(size)}
              className={cn(
                "h-9 w-12 rounded-md border font-mono text-[12px]",
                Number(fontSize) === size
                  ? "border-primary/50 bg-primary/10 text-foreground"
                  : "border-border text-muted-foreground hover:text-foreground",
              )}
            >
              {size}px
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 rounded-md border border-border bg-background/50 p-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-[12.5px] font-medium text-foreground">
            <Volume2 className="h-3.5 w-3.5 text-primary" />
            Audio notifications
          </div>
          <p className="mt-1 text-[11px] leading-5 text-muted-foreground">
            Play a completion melody and a different alert when the AI needs your attention. Save preferences to sync this setting.
          </p>
        </div>
        <Switch
          checked={audioNotifications}
          onCheckedChange={setAudioNotifications}
          aria-label="Enable audio notifications"
        />
      </div>

      <button
        type="button"
        disabled={!audioNotifications || saving}
        onClick={async () => {
          const unlocked = await unlockAudioNotifications();
          if (!unlocked) {
            toast.error("Audio playback is unavailable in this browser.");
            return;
          }
          playAudioNotification("attention");
          window.setTimeout(() => playAudioNotification("complete"), 550);
        }}
        className="inline-flex h-8 items-center rounded-md border border-border px-2.5 text-[11.5px] text-muted-foreground transition-colors hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
      >
        Preview both sounds
      </button>

      <button
        type="button"
        onClick={save}
        disabled={saving}
        className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[12.5px] font-medium text-primary-foreground disabled:opacity-60"
      >
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
        Save preferences
      </button>
    </section>
  );
}