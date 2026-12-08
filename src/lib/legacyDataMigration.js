import { legacyBase44 } from "@/api/legacyBase44Client";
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
  if (!userId || !legacyBase44.auth.hasToken()) return { migrated: false, reason: "no-session" };

  const status = await dataClient.migrationStatus();
  if (status.completed?.includes(MIGRATION_KEY)) return { migrated: false, reason: "already-complete" };

  for (const entityName of ENTITY_ORDER) {
    const source = legacyBase44.entities[entityName];
    const target = dataClient.entities[entityName];
    let cursor;

    for (let page = 0; page < 10000; page += 1) {
      const result = await source.filter({}, { limit: PAGE_SIZE, cursor });
      const records = itemsFrom(result);
      for (const batch of chunks(records, BATCH_SIZE)) {
        await target.bulkCreate(batch);
      }
      if (Array.isArray(result) || !result.has_more) break;
      if (!result.next_cursor || result.next_cursor === cursor || page === 9999) {
        throw new Error(`Legacy data migration could not continue safely while reading ${entityName}.`);
      }
      cursor = result.next_cursor;
    }
  }

  await dataClient.migrationComplete(MIGRATION_KEY);
  return { migrated: true };
}
