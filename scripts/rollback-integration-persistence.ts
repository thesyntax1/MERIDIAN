import { postgresMigrationDatabase } from "../server/database";
import { rollbackIntegrationSchema } from "../server/integrations/migrations";

const connectionString = process.env.MERIDIAN_MIGRATION_DATABASE_URL;
if (!connectionString) throw new Error("MERIDIAN_MIGRATION_DATABASE_URL is required for the guarded integration rollback");
if (process.env.MERIDIAN_CONFIRM_INTEGRATION_ROLLBACK !== "1") {
  throw new Error("Set MERIDIAN_CONFIRM_INTEGRATION_ROLLBACK=1 after pausing the application and taking a backup");
}

// This migration-only connection does not apply forward migrations before rollback.
const db = await postgresMigrationDatabase(connectionString);
try {
  await rollbackIntegrationSchema(db);
  console.info("Integration RLS v16, credential lifecycle v15, credential vault v14, history protection v13, and persistence v12 were rolled back; legacy schema/data were left intact.");
} finally {
  await db.close();
}
