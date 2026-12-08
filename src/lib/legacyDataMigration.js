import { base44 } from "@/api/base44Client";
import { dataClient, getLegacyMigrationStatus, markLegacyMigrationComplete } from "@/api/dataClient";

const LEGACY_ENTITY_ORDER = [
  "Project",
  "AIProviderConfig",
  "ProjectFile",
  "ProjectVersion",
  "ChatConversation",
  "ChatMessage",
  "GenerationHistory",
];

const PAGE_SIZE = 100;
const IMPORT_BATCH_SIZE = 20;

/**
 * Copies the signed-in user's Base44 records into D1 before the app switches
 * reads and writes to the first-party store. Original record IDs are retained
 * so project/file/conversation relationships remain intact.
 */
export async function migrateLegacyData() {
  const status = await getLegacyMigrationStatus();
  if (status.complete) return { migrated: false, alreadyComplete: true };

  let imported = 0;
  for (const entityName of LEGACY_ENTITY_ORDER) {
    let cursor;
    let pageCount = 0;
    while (true) {
      pageCount += 1;
      if (pageCount > 10000) throw new Error("Legacy data migration exceeded its safety limit.");
      const result = await base44.entities[entityName].filter({}, { limit: PAGE_SIZE, cursor });
      const items = Array.isArray(result) ? result : (result.items ?? []);
      for (let index = 0; index < items.length; index += IMPORT_BATCH_SIZE) {
        const batch = items.slice(index, index + IMPORT_BATCH_SIZE);
        if (batch.length) {
          await dataClient.entities[entityName].bulkCreate(batch);
          imported += batch.length;
        }
      }

      if (Array.isArray(result) || !result.has_more) break;
      if (!result.next_cursor || result.next_cursor === cursor) {
        throw new Error(`Legacy data migration could not continue while reading ${entityName}.`);
      }
      cursor = result.next_cursor;
    }
  }

  await markLegacyMigrationComplete();
  return { migrated: true, imported };
}
