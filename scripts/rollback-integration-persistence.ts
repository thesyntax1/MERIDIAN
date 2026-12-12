import { postgresDatabase } from "../server/database";
import { rollbackIntegrationPersistence } from "../server/integrations/migrations";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required for the guarded integration rollback");
if (process.env.MERIDIAN_CONFIRM_INTEGRATION_ROLLBACK !== "1") {
  throw new Error("Set MERIDIAN_CONFIRM_INTEGRATION_ROLLBACK=1 after pausing the application and taking a backup");
}

const db = await postgresDatabase(connectionString);
try {
  await rollbackIntegrationPersistence(db);
  console.info("Integration persistence migration v12 was rolled back; legacy schema/data were left intact.");
} finally {
  await db.close();
}
