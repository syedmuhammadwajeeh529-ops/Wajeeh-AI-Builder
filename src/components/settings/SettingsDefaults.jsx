import { useState } from "react";
import { Loader2, Save } from "lucide-react";
import { toast } from "sonner";
import { authClient } from "@/api/authClient";

const FIELDS = [
  { key: "language", label: "Preferred language", placeholder: "e.g. Python" },
  { key: "frontend", label: "Preferred frontend", placeholder: "e.g. HTML + CSS" },
  { key: "backend", label: "Preferred backend", placeholder: "e.g. FastAPI" },
  { key: "database", label: "Preferred database", placeholder: "e.g. PostgreSQL" },
];

export default function SettingsDefaults({ user, onSaved }) {
  const defaults = user?.defaults ?? {};
  const [form, setForm] = useState({
    language: defaults.language ?? "",
    frontend: defaults.frontend ?? "",
    backend: defaults.backend ?? "",
    database: defaults.database ?? "",
  });
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await authClient.updateMe({ defaults: form });
      toast.success("Project defaults saved");
      onSaved?.();
    } catch (error) {
      toast.error(error?.message ?? "Could not save your defaults");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section id="defaults" className="space-y-3 rounded-lg border border-border bg-card p-4 sm:p-5">
      <div>
        <h2 className="text-[14px] font-medium text-foreground">Project defaults</h2>
        <p className="mt-1 text-[12px] text-muted-foreground">
          Pre-filled when you start a new project. You can always override them per project.
        </p>
      </div>

      <div className="grid gap-2.5 sm:grid-cols-2">
        {FIELDS.map((field) => (
          <label key={field.key} className="block">
            <span className="font-mono text-[10.5px] text-muted-foreground">{field.label}</span>
            <input
              value={form[field.key]}
              onChange={(event) => setForm((previous) => ({ ...previous, [field.key]: event.target.value }))}
              placeholder={field.placeholder}
              className="mt-1 h-9 w-full rounded-md border border-border bg-background/60 px-2.5 text-[12.5px] text-foreground placeholder:text-muted-foreground/60 focus:border-primary/50 focus:outline-none"
            />
          </label>
        ))}
      </div>

      <button
        type="button"
        onClick={save}
        disabled={saving}
        className="inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-3 text-[12.5px] font-medium text-primary-foreground disabled:opacity-60"
      >
        {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
        Save defaults
      </button>
    </section>
  );
}