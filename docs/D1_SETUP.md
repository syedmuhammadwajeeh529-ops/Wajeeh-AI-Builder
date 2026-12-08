# Cloudflare D1 setup

The first-party data layer uses a Cloudflare D1 database exposed to the Worker as `env.DB`.

## Create and bind the database

1. Create a D1 database in the Cloudflare account that hosts Wajeeh AI Builder:

   ```bash
   npx wrangler d1 create wajeeh-ai-builder
   ```

2. Copy the returned database ID into `wrangler.jsonc` using this binding:

   ```jsonc
   "d1_databases": [
     {
       "binding": "DB",
       "database_name": "wajeeh-ai-builder",
       "database_id": "YOUR_REAL_DATABASE_ID",
       "migrations_dir": "migrations"
     }
   ]
   ```

3. Apply the schema:

   ```bash
   npx wrangler d1 migrations apply wajeeh-ai-builder --remote
   ```

4. Configure the same D1 binding for the local development environment.

Do not deploy the Worker until the real `DB` binding exists and both migrations have been applied. The application returns a clear 503 response when the binding is missing.

## Existing Base44 data

The first authenticated app load copies the signed-in user's existing records into D1 in dependency order. Original record IDs are preserved so project/file/conversation relationships remain intact. The import is idempotent and records a per-user completion marker only after every collection has been copied.

The Base44 SDK is intentionally retained during this transition for session authentication and reading the old records. Do not remove it or delete the legacy entity definitions until D1 has been provisioned, the migration has run successfully for existing users, and the first-party authentication replacement is ready.
