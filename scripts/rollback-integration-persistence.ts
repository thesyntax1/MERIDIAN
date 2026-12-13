import { postgresDatabase } from "../server/database";
import { rollbackIntegrationSchema } from "../server/integrations/migrations";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("DATABASE_URL is required for the guarded integration rollback");
if (process.env.MERIDIAN_CONFIRM_INTEGRATION_ROLLBACK !== "1") {
  throw new Error("Set MERIDIAN_CONFIRM_INTEGRATION_ROLLBACK=1 after pausing the application and taking a backup");
}

const db = await postgresDatabase(connectionString);
try {
  await rollbackIntegrationSchema(db);
  console.info("Integration RLS v16, credential lifecycle v15, credential vault v14, history protection v13, and persistence v12 were rolled back; legacy schema/data were left intact.");
} finally {
  await db.close();
}
