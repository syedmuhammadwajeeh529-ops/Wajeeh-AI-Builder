import { useState } from "react";
import { Check, Loader2, PlugZap } from "lucide-react";
import { toast } from "sonner";
import { appData } from "@/api/appData";
import { testProvider } from "@/lib/ai-fns";
import { deleteProviderCredential, saveProviderCredential } from "@/api/providerCredentials";
import { CATEGORY_LABELS, getModelMetadata, getProvider } from "@/lib/ai/providers";
import { cn } from "@/lib/utils";

const STATUS_STYLES = {
  active: "border-success/30 bg-success/10 text-success",
  inactive: "border-destructive/40 bg-destructive/10 text-destructive",
  unconfigured: "border-border bg-secondary text-muted-foreground",
};

export default function ProviderCard({ config, credential, storageAvailable, isDefault, onSetDefault, onSaved, onCredentialSaved }) {
  const provider = getProvider(config.provider_key);
  const [model, setModel] = useState(config.model || provider.defaultModel || "");
  const [baseUrl, setBaseUrl] = useState(config.base_url ?? "");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState(null);
  const [apiKey, setApiKey] = useState("");
  const [savingCredential, setSavingCredential] = useState(false);
  const [removingCredential, setRemovingCredential] = useState(false);
  const modelMetadata = getModelMetadata(config.provider_key, model || provider.defaultModel);

  const save = async () => {
    setSaving(true);
    try {
      await appData.entities.AIProviderConfig.update(config.id, {
        model,
        base_url: baseUrl,
      });
      toast.success(`${provider.name} saved`);
      onSaved?.();
    } catch (error) {
      toast.error(error?.message ?? "Could not save this provider");
    } finally {
      setSaving(false);
    }
  };

  const saveCredential = async () => {
    if (!apiKey.trim()) {
      toast.error("Enter an API key first");
      return;
    }
    setSavingCredential(true);
    try {
      await saveProviderCredential(config.provider_key, apiKey.trim());
      setApiKey("");
      toast.success(`${provider.name} API key encrypted and saved`);
      onCredentialSaved?.();
    } catch (error) {
      toast.error(error?.message ?? "Could not save this API key");
    } finally {
      setSavingCredential(false);
    }
  };

  const removeCredential = async () => {
    setRemovingCredential(true);
    try {
      await deleteProviderCredential(config.provider_key);
      setApiKey("");
      toast.success(`${provider.name} personal API key removed`);
      onCredentialSaved?.();
    } catch (error) {
      toast.error(error?.message ?? "Could not remove this API key");
    } finally {
      setRemovingCredential(false);
    }
  };

  const test = async () => {
    setTesting(true);
    setResult(null);
    try {
      const response = await testProvider({
        data: { providerKey: config.provider_key, model, baseUrl },
      });
      setResult(response);
      await appData.entities.AIProviderConfig.update(config.id, {
        latency_ms: response.latencyMs,
        last_checked_at: new Date().toISOString(),
        status: response.ok ? "active" : "inactive",
      });
      onSaved?.();
    } catch (error) {
      setResult({ ok: false, error: error?.message ?? "Connection failed" });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="rounded-lg border border-border bg-card p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <p className="text-[13px] font-medium text-foreground">{provider.name}</p>
            {isDefault && (
              <span className="inline-flex items-center gap-1 rounded border border-primary/30 bg-primary/10 px-1.5 py-0.5 font-mono text-[9.5px] text-primary">
                <Check className="h-2.5 w-2.5" /> default
              </span>
            )}
          </div>
          <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">
            {CATEGORY_LABELS[config.category] ?? config.category} · {config.provider_key}
          </p>
          <p className="mt-1 max-w-md text-[11.5px] leading-5 text-muted-foreground">{provider.description}</p>
        </div>
        <span className={cn("shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px]", STATUS_STYLES[config.status] ?? STATUS_STYLES.unconfigured)}>
          {config.status ?? "unconfigured"}
        </span>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="block">
          <span className="font-mono text-[10px] text-muted-foreground">model</span>
          <select
            value={model}
            onChange={(event) => setModel(event.target.value)}
            className="mt-1 h-8 w-full rounded border border-border bg-background/60 px-2 text-[11.5px] text-foreground focus:border-primary/50 focus:outline-none"
          >
            {provider.models.map((option) => (
              <option key={option} value={option}>{getModelMetadata(config.provider_key, option).label} · {option}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="font-mono text-[10px] text-muted-foreground">base URL</span>
          <input
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder={provider.defaultBaseUrl || "https://…/v1"}
            disabled={!provider.requiresBaseUrl}
            className="mt-1 h-8 w-full rounded border border-border bg-background/60 px-2 font-mono text-[11.5px] text-foreground placeholder:text-muted-foreground/60 focus:border-primary/50 focus:outline-none disabled:opacity-50"
          />
        </label>
      </div>

      <div className="mt-2 rounded border border-border bg-background/50 px-2.5 py-2">
        <p className="text-[10.5px] leading-4 text-muted-foreground">{modelMetadata.description}</p>
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 font-mono text-[9px] text-muted-foreground">
          <span>{modelMetadata.contextWindow ? `${(modelMetadata.contextWindow / 1_000_000).toFixed(2)}M context` : "dynamic context"}</span>
          <span>{modelMetadata.maxOutputTokens ? `${modelMetadata.maxOutputTokens.toLocaleString()} max output/request` : "dynamic output limit"}</span>
          <span>{modelMetadata.supportsStructuredOutputs ? "structured output" : "no structured output"}</span>
          {modelMetadata.defaultReasoningEffort && <span>reasoning: {modelMetadata.defaultReasoningEffort}</span>}
          {modelMetadata.accessLabel && <span>{modelMetadata.accessLabel}</span>}
          {!modelMetadata.pricing && <span className="text-amber-600 dark:text-amber-400">server pricing override required</span>}
        </div>
        <p className="mt-1 text-[9px] leading-4 text-muted-foreground">
          Model input: {modelMetadata.inputModalities.join(", ")}. Builder currently sends: {modelMetadata.builderInputModalities.join(", ")}.
        </p>
      </div>

      {provider.requiresKey && (
        <div className="mt-3 space-y-2 rounded border border-border bg-background/50 p-2.5">
          <label className="block">
            <span className="font-mono text-[10px] text-muted-foreground">personal API key</span>
            <input
              type="password"
              autoComplete="new-password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder={credential?.userConfigured ? "Saved securely · enter a new key to replace" : "Paste provider API key"}
              disabled={!storageAvailable || savingCredential || removingCredential}
              className="mt-1 h-8 w-full rounded border border-border bg-background px-2 font-mono text-[11.5px] text-foreground placeholder:text-muted-foreground/60 focus:border-primary/50 focus:outline-none disabled:opacity-50"
            />
          </label>
          <p className="text-[10px] leading-4 text-muted-foreground">
            {credential?.userConfigured
              ? "Your personal key is encrypted at rest and is never shown again."
              : credential?.serverConfigured
                ? `No personal key saved. The server's ${provider.apiKeyEnv} key will be used.`
                : "No personal or server key is configured for this provider."}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={saveCredential}
              disabled={!storageAvailable || !apiKey.trim() || savingCredential || removingCredential}
              className="inline-flex h-7 items-center rounded bg-primary px-2.5 text-[10.5px] font-medium text-primary-foreground disabled:opacity-50"
            >
              {savingCredential ? "Saving…" : credential?.userConfigured ? "Replace personal key" : "Save personal key"}
            </button>
            {credential?.userConfigured && (
              <button
                type="button"
                onClick={removeCredential}
                disabled={savingCredential || removingCredential}
                className="inline-flex h-7 items-center rounded border border-border px-2.5 text-[10.5px] text-muted-foreground disabled:opacity-50"
              >
                {removingCredential ? "Removing…" : "Remove personal key"}
              </button>
            )}
          </div>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={save}
          disabled={saving}
          className="inline-flex h-8 items-center gap-1.5 rounded bg-primary px-2.5 text-[11.5px] font-medium text-primary-foreground disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
          Save
        </button>
        <button
          type="button"
          onClick={test}
          disabled={testing}
          className="inline-flex h-8 items-center gap-1.5 rounded border border-border px-2.5 text-[11.5px] text-foreground disabled:opacity-60"
        >
          {testing ? <Loader2 className="h-3 w-3 animate-spin" /> : <PlugZap className="h-3 w-3" />}
          Test connection
        </button>
        {!isDefault && (
          <button
            type="button"
            onClick={() => onSetDefault(config)}
            className="inline-flex h-8 items-center rounded border border-border px-2.5 font-mono text-[10.5px] text-muted-foreground hover:text-foreground"
          >
            set default
          </button>
        )}
        {config.latency_ms ? (
          <span className="font-mono text-[10px] text-muted-foreground">{config.latency_ms} ms</span>
        ) : null}
      </div>

      {result && (
        <p
          className={cn(
            "mt-2 rounded border px-2 py-1.5 font-mono text-[10.5px]",
            result.ok ? "border-success/30 bg-success/10 text-success" : "border-destructive/40 bg-destructive/10 text-destructive",
          )}
        >
          {result.ok ? `connected · ${result.latencyMs} ms` : result.error ?? "connection failed"}
        </p>
      )}
    </div>
  );
}