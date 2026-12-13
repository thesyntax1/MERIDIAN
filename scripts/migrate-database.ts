import { applyPostgresMigrations, postgresMigrationDatabase } from "../server/database";

async function main() {
  const connectionString = process.env.MERIDIAN_MIGRATION_DATABASE_URL;
  if (!connectionString) throw new Error("MERIDIAN_MIGRATION_DATABASE_URL is required for the explicit migration command");
  const db = await postgresMigrationDatabase(connectionString);
  try {
    await applyPostgresMigrations(db);
    console.info("Meridian schema migration completed.");
  } finally {
    await db.close();
  }
}

main().catch(() => {
  console.error("Meridian migration failed closed. Verify the authorized migration role and schema history; connection details are not logged.");
  process.exitCode = 1;
});
