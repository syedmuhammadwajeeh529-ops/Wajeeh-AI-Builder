import { Router } from "express";
import { PROVIDER_CATALOG } from "../../src/lib/ai/providers.js";
import {
  deleteUserProviderCredential,
  listUserProviderCredentialStatuses,
  saveUserProviderCredential,
  providerCredentialEncryptionAvailable,
} from "../ai/provider-secrets.js";

const router = Router();

function providerForRequest(request, response) {
  const provider = PROVIDER_CATALOG.find((item) => item.key === request.params.providerKey);
  if (!provider) {
    response.status(404).json({ error: "Unknown AI provider", code: "UNKNOWN_AI_PROVIDER" });
    return null;
  }
  return provider;
}

router.get("/", async (request, response, next) => {
  try {
    const ownerId = String(request.user.id);
    const saved = await listUserProviderCredentialStatuses(ownerId);
    const byKey = new Map(saved.map((row) => [row.provider_key, row]));
    return response.json({
      storageAvailable: providerCredentialEncryptionAvailable(),
      providers: PROVIDER_CATALOG.map((provider) => {
        const record = byKey.get(provider.key);
        return {
          providerKey: provider.key,
          userConfigured: Boolean(record),
          serverConfigured: Boolean(provider.apiKeyEnv && process.env[provider.apiKeyEnv]?.trim()),
          updatedAt: record?.updated_at instanceof Date ? record.updated_at.toISOString() : (record?.updated_at ?? null),
        };
      }),
    });
  } catch (error) {
    next(error);
  }
});

router.put("/:providerKey", async (request, response, next) => {
  try {
    const provider = providerForRequest(request, response);
    if (!provider) return;
    if (!provider.requiresKey) {
      return response.status(400).json({ error: "This provider does not accept an API key", code: "PROVIDER_KEY_NOT_REQUIRED" });
    }
    const apiKey = typeof request.body?.apiKey === "string" ? request.body.apiKey.trim() : "";
    const hasControlCharacters = [...apiKey].some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    });
    if (apiKey.length < 8 || Buffer.byteLength(apiKey, "utf8") > 4096 || hasControlCharacters) {
      return response.status(400).json({ error: "Enter a valid provider API key", code: "INVALID_PROVIDER_KEY" });
    }
    await saveUserProviderCredential(String(request.user.id), provider.key, apiKey);
    return response.json({ success: true, configured: true });
  } catch (error) {
    next(error);
  }
});

router.delete("/:providerKey", async (request, response, next) => {
  try {
    const provider = providerForRequest(request, response);
    if (!provider) return;
    const removed = await deleteUserProviderCredential(String(request.user.id), provider.key);
    return response.json({ success: true, removed });
  } catch (error) {
    next(error);
  }
});

export default router;
