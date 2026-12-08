# Cloudflare D1 setup

The first-party data layer uses a Cloudflare D1 database exposed to the Worker as `env.DB`.

1. Create a D1 database in the Cloudflare account that hosts Wajeeh AI Builder.
2. Add a D1 binding named `DB` to the Worker.
3. Apply the schema:

   ```bash
   npx wrangler d1 migrations apply <DATABASE_NAME> --remote
   ```

4. Configure the same binding in the local Wrangler environment for development.

The schema is in `migrations/0001_app_records.sql`. Do not deploy the Worker until the `DB` binding exists and the migration has been applied.

Existing Base44 records are not deleted by this migration. The Base44 SDK remains temporarily for authentication and the legacy-data export/import stage. Existing project data must be migrated before the legacy data service is removed.
