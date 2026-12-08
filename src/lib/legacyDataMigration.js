import { getAccessToken } from "@base44/sdk";
import { dataClient } from "@/api/dataClient";

const MIGRATION_KEY = "base44-records-v1";
const ENTITY_ORDER = [
  "Project",
  "AIProviderConfig",
  "ProjectFile",
  "ProjectVersion",
  "ChatConversation",
  "ChatMessage",
  "GenerationHistory",
];
const PAGE_SIZE = 100;
const BATCH_SIZE = 20;

function itemsFrom(result) {
  return Array.isArray(result) ? result : (result?.items ?? []);
}

function chunks(items, size) {
  const result = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
}

/**
 * Copies the signed-in user's Base44 records into MySQL while preserving IDs,
 * timestamps and project relationships. It is safe to retry after interruption.
 */
export async function migrateLegacyData(userId) {
  const token = getAccessToken();
  if (!userId || !token) return { migrated: false, reason: "no-session" };

  const status = await dataClient.legacyMigration.status(token);
  if (status.completed?.includes(MIGRATION_KEY)) return { migrated: false, reason: "already-complete" };

  for (const entityName of ENTITY_ORDER) {
    const source = (await import("@/api/legacyBase44Client")).legacyBase44.entities[entityName];
    let cursor;

    for (let page = 0; page < 10000; page += 1) {
      const result = await source.filter({}, { limit: PAGE_SIZE, cursor });
      const records = itemsFrom(result);
      for (const batch of chunks(records, BATCH_SIZE)) {
        await dataClient.legacyMigration.bulkCreate(entityName, batch, token);
      }
      if (Array.isArray(result) || !result.has_more) break;
      if (!result.next_cursor || result.next_cursor === cursor || page === 9999) {
        throw new Error(`Legacy data migration could not continue safely while reading ${entityName}.`);
      }
      cursor = result.next_cursor;
    }
  }

  await dataClient.legacyMigration.complete(MIGRATION_KEY, token);
  return { migrated: true };
}
