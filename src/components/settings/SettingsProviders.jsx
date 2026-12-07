import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import ProviderCard from "@/components/settings/ProviderCard";
import { ensureProviderConfigs } from "@/lib/projectData";

export default function SettingsProviders() {
  const [configs, setConfigs] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const list = await ensureProviderConfigs();
      setConfigs(list);
    } catch (error) {
      toast.error(error?.message ?? "Could not load providers");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const setDefault = async (config) => {
    try {
      await base44.entities.AIProviderConfig.updateMany({ is_default: true }, { $set: { is_default: false } });
      await base44.entities.AIProviderConfig.update(config.id, { is_default: true });
      toast.success(`${config.display_name} is now the default provider`);
      load();
    } catch (error) {
      toast.error(error?.message ?? "Could not change the default provider");
    }
  };

  return (
    <section id="providers" className="space-y-3 rounded-lg border border-border bg-card p-4 sm:p-5">
      <div>
        <h2 className="text-[14px] font-medium text-foreground">AI providers</h2>
        <p className="mt-1 text-[12px] leading-5 text-muted-foreground">
          Every AI operation goes through one provider layer, so the engine can be swapped without touching the app.
          The built-in engine works out of the box; external and local endpoints are optional.
        </p>
        <p className="mt-1.5 rounded border border-border bg-background/50 px-2 py-1.5 font-mono text-[10px] leading-4 text-muted-foreground">
          external providers stay unavailable until an API key is stored in the app dashboard&apos;s Secrets page
        </p>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-6 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="font-mono text-[11px]">Loading providers…</span>
        </div>
      ) : (
        <div className="space-y-2.5">
          {configs.map((config) => (
            <ProviderCard
              key={config.id}
              config={config}
              isDefault={Boolean(config.is_default)}
              onSetDefault={setDefault}
              onSaved={load}
            />
          ))}
        </div>
      )}
    </section>
  );
}