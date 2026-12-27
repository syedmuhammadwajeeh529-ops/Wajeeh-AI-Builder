import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { appData } from "@/api/appData";
import ProviderCard from "@/components/settings/ProviderCard";
import { ensureProviderConfigs } from "@/lib/projectData";
import { listProviderCredentials } from "@/api/providerCredentials";

export default function SettingsProviders() {
  const [configs, setConfigs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [credentials, setCredentials] = useState([]);
  const [storageAvailable, setStorageAvailable] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, credentialState] = await Promise.all([
        ensureProviderConfigs(),
        listProviderCredentials(),
      ]);
      setConfigs(list);
      setCredentials(credentialState.providers ?? []);
      setStorageAvailable(Boolean(credentialState.storageAvailable));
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
      await appData.entities.AIProviderConfig.updateMany({ is_default: true }, { $set: { is_default: false } });
      await appData.entities.AIProviderConfig.update(config.id, { is_default: true });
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
          Gemini, OpenRouter, and OpenAI connect through deployment keys or encrypted personal provider keys.
        </p>
        <p className="mt-1.5 rounded border border-border bg-background/50 px-2 py-1.5 font-mono text-[10px] leading-4 text-muted-foreground">
          Deployment keys stay in the Node.js environment. Personal keys are encrypted with AES-256-GCM before MySQL storage and are never returned to the browser.
        </p>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 py-6 text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          <span className="font-mono text-[11px]">Loading providers…</span>
        </div>
      ) : (
        <div className="space-y-2.5">
          {!storageAvailable && (
            <p role="status" className="rounded border border-border bg-background/60 px-3 py-2 text-[11px] leading-5 text-muted-foreground">
              To save personal provider keys, configure PROVIDER_CREDENTIALS_ENCRYPTION_KEY on the Node.js server. Server environment keys will continue to work.
            </p>
          )}
          {configs.map((config) => (
            <ProviderCard
              key={config.id}
              config={config}
              credential={credentials.find((item) => item.providerKey === config.provider_key)}
              storageAvailable={storageAvailable}
              isDefault={Boolean(config.is_default)}
              onSetDefault={setDefault}
              onSaved={load}
              onCredentialSaved={load}
            />
          ))}
        </div>
      )}
    </section>
  );
}