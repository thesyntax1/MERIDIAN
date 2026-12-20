import { chmod, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import type { PoolClient } from "pg";
import { migrations, schemaVersion } from "./schema";
import { isNonProductionVercelDeployment, type DeploymentEnvironment } from "./deployment-policy";

export type Query = {
  query<T extends Record<string, unknown> = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[] }>;
  exec(sql: string): Promise<unknown>;
};
export type Database = Query & { transaction<T>(work: (tx: Query) => Promise<T>): Promise<T>; close(): Promise<void> };

const schemaOwnerRole = "meridian_schema_owner";
const migrationRole = "meridian_migrator";
const runtimeRole = "meridian_runtime";
const migrationLock = 741008193;
const expectedVersions = migrations.map(({ version }) => version);

/** Shared fail-closed policy; role names are parameters so the disposable PostgreSQL test can use isolated roles. */
export async function assertApprovedPrivilegedRoleMemberships(
  client: Pick<Query, "query">,
  ownerRoleName = schemaOwnerRole,
  migrationRoleName = migrationRole,
) {
  const { rows: [membershipPosture] } = await client.query<{
    expected_migration_owner_membership: boolean;
    no_unexpected_schema_owner_memberships: boolean;
    no_migrator_memberships: boolean;
  }>(`
    SELECT
      EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members membership
        WHERE membership.roleid = owner_role.oid AND membership.member = migrator_role.oid
          AND NOT membership.admin_option AND NOT membership.inherit_option AND membership.set_option)
        AS expected_migration_owner_membership,
      NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members membership
        WHERE membership.roleid = owner_role.oid AND membership.member <> migrator_role.oid)
        AS no_unexpected_schema_owner_memberships,
      NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members membership
        WHERE membership.roleid = migrator_role.oid) AS no_migrator_memberships
    FROM pg_catalog.pg_roles owner_role
    JOIN pg_catalog.pg_roles migrator_role ON migrator_role.rolname = $2
    WHERE owner_role.rolname = $1`, [ownerRoleName, migrationRoleName]);
  if (!membershipPosture || !membershipPosture.expected_migration_owner_membership
    || !membershipPosture.no_unexpected_schema_owner_memberships || !membershipPosture.no_migrator_memberships) {
    throw new Error("Privileged database role membership policy is not approved");
  }
}

// Multi-source reports should observe a single committed snapshot without blocking workspace writers.
export function readSnapshot<T>(db: Database, work: (tx: Query) => Promise<T>) {
  return db.transaction(async (tx) => {
    await tx.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    return work(tx);
  });
}

async function initializeEmbedded(db: Database) {
  try {
    await db.transaction(async (tx) => {
      await tx.exec(`CREATE SCHEMA IF NOT EXISTS meridian;
        CREATE TABLE IF NOT EXISTS meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());`);
      const { rows } = await tx.query<{ version: number }>("SELECT version FROM meridian.schema_versions ORDER BY version DESC LIMIT 1");
      const current = rows[0]?.version ?? 0;
      if (current > schemaVersion) throw new Error("Unsupported Meridian schema version");
      for (const { version, sql } of migrations) {
        if (version <= current) continue;
        await tx.exec(sql);
        await tx.query("INSERT INTO meridian.schema_versions (version) VALUES ($1)", [version]);
      }
    });
    return db;
  } catch (error) { await db.close(); throw error; }
}

export async function embeddedDatabase(dataDir?: string): Promise<Database> {
  if (dataDir) {
    await mkdir(dirname(dataDir), { recursive: true, mode: 0o700 });
    await mkdir(dataDir, { recursive: true, mode: 0o700 });
    await chmod(dataDir, 0o700);
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const client = new PGlite(dataDir);
  await client.waitReady;
  const db: Database = {
    query: (sql, values) => client.query(sql, values), exec: (sql) => client.exec(sql),
    transaction: (work) => client.transaction((tx) => work({ query: (sql, vals) => tx.query(sql, vals), exec: (sql) => tx.exec(sql) })),
    close: () => client.close(),
  };
  return initializeEmbedded(db);
}

async function checkRuntimeConnection(client: Pick<PoolClient, "query">) {
  try {
    const { rows: [role] } = await client.query<{
      session_user: string; current_user: string; runtime_login: boolean; runtime_superuser: boolean; runtime_bypassrls: boolean;
      runtime_createdb: boolean; runtime_createrole: boolean; runtime_replication: boolean; runtime_inherit: boolean;
      owner_login: boolean; owner_superuser: boolean; owner_bypassrls: boolean; owner_createdb: boolean;
      owner_createrole: boolean; owner_replication: boolean; owner_inherit: boolean;
      migrator_login: boolean; migrator_superuser: boolean; migrator_bypassrls: boolean; migrator_createdb: boolean;
      migrator_createrole: boolean; migrator_replication: boolean; migrator_inherit: boolean;
      owner_membership: boolean; migrator_membership: boolean; no_memberships: boolean; no_runtime_memberships: boolean;
      owner_no_memberships: boolean; migrator_no_unexpected_memberships: boolean;
      schema_owner_matches: boolean; schema_usage: boolean; schema_create: boolean; no_schema_create: boolean; database_create: boolean;
      database_owner: boolean; owns_relation: boolean; owns_function: boolean; owns_type: boolean;
    }>(`
      SELECT session_user::text AS session_user, current_user::text AS current_user,
        runtime_role.rolcanlogin AS runtime_login, runtime_role.rolsuper AS runtime_superuser,
        runtime_role.rolbypassrls AS runtime_bypassrls, runtime_role.rolcreatedb AS runtime_createdb,
        runtime_role.rolcreaterole AS runtime_createrole, runtime_role.rolreplication AS runtime_replication,
        runtime_role.rolinherit AS runtime_inherit,
        owner_role.rolcanlogin AS owner_login, owner_role.rolsuper AS owner_superuser,
        owner_role.rolbypassrls AS owner_bypassrls, owner_role.rolcreatedb AS owner_createdb,
        owner_role.rolcreaterole AS owner_createrole, owner_role.rolreplication AS owner_replication,
        owner_role.rolinherit AS owner_inherit,
        migrator_role.rolcanlogin AS migrator_login, migrator_role.rolsuper AS migrator_superuser,
        migrator_role.rolbypassrls AS migrator_bypassrls, migrator_role.rolcreatedb AS migrator_createdb,
        migrator_role.rolcreaterole AS migrator_createrole, migrator_role.rolreplication AS migrator_replication,
        migrator_role.rolinherit AS migrator_inherit,
        pg_catalog.pg_has_role(runtime_role.oid, owner_role.oid, 'MEMBER') AS owner_membership,
        pg_catalog.pg_has_role(runtime_role.oid, migrator_role.oid, 'MEMBER') AS migrator_membership,
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members membership WHERE membership.member = runtime_role.oid) AS no_memberships,
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members membership WHERE membership.roleid = runtime_role.oid) AS no_runtime_memberships,
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members membership WHERE membership.member = owner_role.oid) AS owner_no_memberships,
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members membership
          WHERE membership.member = migrator_role.oid AND membership.roleid <> owner_role.oid) AS migrator_no_unexpected_memberships,
        app_namespace.nspowner = owner_role.oid AS schema_owner_matches,
        pg_catalog.has_schema_privilege(runtime_role.oid, app_namespace.oid, 'USAGE') AS schema_usage,
        pg_catalog.has_schema_privilege(runtime_role.oid, app_namespace.oid, 'CREATE') AS schema_create,
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace other_schema
          WHERE other_schema.nspname !~ '^pg_' AND other_schema.nspname <> 'information_schema'
            AND pg_catalog.has_schema_privilege(runtime_role.oid, other_schema.oid, 'CREATE')) AS no_schema_create,
        pg_catalog.has_database_privilege(runtime_role.oid, current_database(), 'CREATE') AS database_create,
        db_info.datdba = runtime_role.oid AS database_owner,
        EXISTS (SELECT 1 FROM pg_catalog.pg_class relation_object WHERE relation_object.relnamespace = app_namespace.oid AND relation_object.relowner = runtime_role.oid) AS owns_relation,
        EXISTS (SELECT 1 FROM pg_catalog.pg_proc function_object WHERE function_object.pronamespace = app_namespace.oid AND function_object.proowner = runtime_role.oid) AS owns_function,
        EXISTS (SELECT 1 FROM pg_catalog.pg_type type_object WHERE type_object.typnamespace = app_namespace.oid AND type_object.typowner = runtime_role.oid) AS owns_type
      FROM pg_catalog.pg_roles runtime_role
      JOIN pg_catalog.pg_roles owner_role ON owner_role.rolname = $1
      JOIN pg_catalog.pg_roles migrator_role ON migrator_role.rolname = $2
      JOIN pg_catalog.pg_namespace app_namespace ON app_namespace.nspname = 'meridian'
      JOIN pg_catalog.pg_database db_info ON db_info.datname = current_database()
      WHERE runtime_role.rolname = current_user AND runtime_role.rolname = $3`, [schemaOwnerRole, migrationRole, runtimeRole]);
    await assertApprovedPrivilegedRoleMemberships(client);
    const safeRole = !!role
      && role.session_user === runtimeRole && role.current_user === runtimeRole
      && role.runtime_login && !role.runtime_superuser && !role.runtime_bypassrls
      && !role.runtime_createdb && !role.runtime_createrole && !role.runtime_replication && !role.runtime_inherit
      && !role.owner_login && !role.owner_superuser && !role.owner_bypassrls
      && !role.owner_createdb && !role.owner_createrole && !role.owner_replication && !role.owner_inherit
      && role.migrator_login && !role.migrator_superuser && !role.migrator_bypassrls
      && !role.migrator_createdb && !role.migrator_createrole && !role.migrator_replication && !role.migrator_inherit
      && !role.owner_membership && !role.migrator_membership && role.no_memberships && role.no_runtime_memberships
      && role.owner_no_memberships && role.migrator_no_unexpected_memberships
      && role.schema_owner_matches && role.schema_usage && !role.schema_create && role.no_schema_create && !role.database_create
      && !role.database_owner && !role.owns_relation && !role.owns_function && !role.owns_type;
    if (!safeRole) throw new Error("Runtime role posture is not approved");

    const { rows: [privileges] } = await client.query<{
      table_privileges_match: boolean; table_acl_safe: boolean;
      sequence_privileges_match: boolean; sequence_acl_safe: boolean; function_acl_safe: boolean;
    }>(`
      SELECT
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class relation
          WHERE relation.relnamespace = app_namespace.oid AND relation.relkind IN ('r', 'p', 'v', 'm', 'f')
            AND ((relation.relname = 'schema_versions' AND (
              NOT pg_catalog.has_table_privilege(runtime_role.oid, relation.oid, 'SELECT')
              OR pg_catalog.has_table_privilege(runtime_role.oid, relation.oid, 'INSERT')
              OR pg_catalog.has_table_privilege(runtime_role.oid, relation.oid, 'UPDATE')
              OR pg_catalog.has_table_privilege(runtime_role.oid, relation.oid, 'DELETE')))
              OR (relation.relname <> 'schema_versions' AND (
                NOT pg_catalog.has_table_privilege(runtime_role.oid, relation.oid, 'SELECT')
                OR NOT pg_catalog.has_table_privilege(runtime_role.oid, relation.oid, 'INSERT')
                OR NOT pg_catalog.has_table_privilege(runtime_role.oid, relation.oid, 'UPDATE')
                OR NOT pg_catalog.has_table_privilege(runtime_role.oid, relation.oid, 'DELETE'))))) AS table_privileges_match,
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class relation
          CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(relation.relacl, pg_catalog.acldefault('r', relation.relowner))) acl
          WHERE relation.relnamespace = app_namespace.oid AND relation.relkind IN ('r', 'p', 'v', 'm', 'f')
            AND (acl.grantee = 0 OR (acl.grantee = runtime_role.oid AND (acl.is_grantable OR
              CASE WHEN relation.relname = 'schema_versions' THEN acl.privilege_type <> 'SELECT'
                ELSE acl.privilege_type NOT IN ('SELECT', 'INSERT', 'UPDATE', 'DELETE') END)))) AS table_acl_safe,
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class sequence_object
          WHERE sequence_object.relnamespace = app_namespace.oid AND sequence_object.relkind = 'S'
            AND (NOT pg_catalog.has_sequence_privilege(runtime_role.oid, sequence_object.oid, 'USAGE')
              OR NOT pg_catalog.has_sequence_privilege(runtime_role.oid, sequence_object.oid, 'SELECT')
              OR pg_catalog.has_sequence_privilege(runtime_role.oid, sequence_object.oid, 'UPDATE'))) AS sequence_privileges_match,
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class sequence_object
          CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(sequence_object.relacl,
            pg_catalog.acldefault('S', sequence_object.relowner))) acl
          WHERE sequence_object.relnamespace = app_namespace.oid AND sequence_object.relkind = 'S'
            AND (acl.grantee = 0 OR (acl.grantee = runtime_role.oid AND
              (acl.is_grantable OR acl.privilege_type NOT IN ('USAGE', 'SELECT'))))) AS sequence_acl_safe,
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc function_object
          CROSS JOIN LATERAL pg_catalog.aclexplode(COALESCE(function_object.proacl,
            pg_catalog.acldefault('f', function_object.proowner))) acl
          WHERE function_object.pronamespace = app_namespace.oid
            AND (acl.grantee = 0 OR acl.grantee = runtime_role.oid)) AS function_acl_safe
      FROM pg_catalog.pg_roles runtime_role
      JOIN pg_catalog.pg_namespace app_namespace ON app_namespace.nspname = 'meridian'
      WHERE runtime_role.rolname = current_user AND runtime_role.rolname = $1`, [runtimeRole]);
    if (!privileges?.table_privileges_match || !privileges.table_acl_safe
      || !privileges.sequence_privileges_match || !privileges.sequence_acl_safe || !privileges.function_acl_safe) {
      throw new Error("Runtime database grants are not approved");
    }

    const { rows } = await client.query<{ version: number }>("SELECT version FROM meridian.schema_versions ORDER BY version");
    const actualVersions = rows.map(({ version }) => Number(version));
    if (actualVersions.length !== expectedVersions.length || actualVersions.some((version, index) => version !== expectedVersions[index])) {
      throw new Error("Runtime schema version is not ready");
    }
  } catch {
    throw new Error("Meridian runtime database readiness check failed");
  }
}

async function checkMigrationLogin(client: Pick<PoolClient, "query">) {
  try {
    const { rows: [role] } = await client.query<{
      session_user: string; current_user: string; migration_login: boolean; migration_superuser: boolean;
      migration_bypassrls: boolean; migration_createdb: boolean; migration_createrole: boolean;
      migration_replication: boolean; migration_inherit: boolean; owner_login: boolean; owner_superuser: boolean;
      owner_bypassrls: boolean; owner_createdb: boolean; owner_createrole: boolean; owner_replication: boolean;
      owner_inherit: boolean; owner_membership: boolean; owner_settable: boolean; no_unexpected_memberships: boolean;
      owner_no_memberships: boolean; owner_can_create_schema: boolean; schema_owner_matches: boolean;
      migration_database_create: boolean; migration_no_schema_create: boolean;
      migration_database_owner: boolean; owner_database_owner: boolean;
      migration_owns_schema: boolean; migration_owns_relation: boolean; migration_owns_function: boolean; migration_owns_type: boolean;
    }>(`
      SELECT session_user::text AS session_user, current_user::text AS current_user,
        migrator_role.rolcanlogin AS migration_login, migrator_role.rolsuper AS migration_superuser,
        migrator_role.rolbypassrls AS migration_bypassrls, migrator_role.rolcreatedb AS migration_createdb,
        migrator_role.rolcreaterole AS migration_createrole, migrator_role.rolreplication AS migration_replication,
        migrator_role.rolinherit AS migration_inherit,
        owner_role.rolcanlogin AS owner_login, owner_role.rolsuper AS owner_superuser,
        owner_role.rolbypassrls AS owner_bypassrls, owner_role.rolcreatedb AS owner_createdb,
        owner_role.rolcreaterole AS owner_createrole, owner_role.rolreplication AS owner_replication,
        owner_role.rolinherit AS owner_inherit,
        pg_catalog.pg_has_role(migrator_role.oid, owner_role.oid, 'MEMBER') AS owner_membership,
        pg_catalog.pg_has_role(migrator_role.oid, owner_role.oid, 'SET') AS owner_settable,
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members membership
          WHERE membership.member = migrator_role.oid AND membership.roleid <> owner_role.oid) AS no_unexpected_memberships,
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_auth_members membership WHERE membership.member = owner_role.oid) AS owner_no_memberships,
        pg_catalog.has_database_privilege(owner_role.oid, current_database(), 'CREATE') AS owner_can_create_schema,
        pg_catalog.has_database_privilege(migrator_role.oid, current_database(), 'CREATE') AS migration_database_create,
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace other_schema
          WHERE other_schema.nspname !~ '^pg_' AND other_schema.nspname <> 'information_schema'
            AND pg_catalog.has_schema_privilege(migrator_role.oid, other_schema.oid, 'CREATE')) AS migration_no_schema_create,
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_namespace app_namespace
          WHERE app_namespace.nspname = 'meridian' AND app_namespace.nspowner <> owner_role.oid) AS schema_owner_matches,
        db_info.datdba = migrator_role.oid AS migration_database_owner,
        db_info.datdba = owner_role.oid AS owner_database_owner,
        EXISTS (SELECT 1 FROM pg_catalog.pg_namespace app_namespace
          WHERE app_namespace.nspname = 'meridian' AND app_namespace.nspowner = migrator_role.oid) AS migration_owns_schema,
        EXISTS (SELECT 1 FROM pg_catalog.pg_class relation_object
          JOIN pg_catalog.pg_namespace app_namespace ON app_namespace.oid = relation_object.relnamespace
          WHERE app_namespace.nspname = 'meridian' AND relation_object.relowner = migrator_role.oid) AS migration_owns_relation,
        EXISTS (SELECT 1 FROM pg_catalog.pg_proc function_object
          JOIN pg_catalog.pg_namespace app_namespace ON app_namespace.oid = function_object.pronamespace
          WHERE app_namespace.nspname = 'meridian' AND function_object.proowner = migrator_role.oid) AS migration_owns_function,
        EXISTS (SELECT 1 FROM pg_catalog.pg_type type_object
          JOIN pg_catalog.pg_namespace app_namespace ON app_namespace.oid = type_object.typnamespace
          WHERE app_namespace.nspname = 'meridian' AND type_object.typowner = migrator_role.oid) AS migration_owns_type
      FROM pg_catalog.pg_roles migrator_role
      JOIN pg_catalog.pg_roles owner_role ON owner_role.rolname = $1
      JOIN pg_catalog.pg_database db_info ON db_info.datname = current_database()
      WHERE migrator_role.rolname = session_user AND migrator_role.rolname = $2`, [schemaOwnerRole, migrationRole]);
    await assertApprovedPrivilegedRoleMemberships(client);
    if (!role || role.session_user !== migrationRole || role.current_user !== migrationRole
      || !role.migration_login || role.migration_superuser || role.migration_bypassrls
      || role.migration_createdb || role.migration_createrole || role.migration_replication || role.migration_inherit
      || role.owner_login || role.owner_superuser || role.owner_bypassrls
      || role.owner_createdb || role.owner_createrole || role.owner_replication || role.owner_inherit
      || !role.owner_membership || !role.owner_settable || !role.no_unexpected_memberships || !role.owner_no_memberships
      || !role.owner_can_create_schema || !role.schema_owner_matches
      || role.migration_database_create || !role.migration_no_schema_create
      || role.migration_database_owner || role.owner_database_owner
      || role.migration_owns_schema || role.migration_owns_relation || role.migration_owns_function || role.migration_owns_type) {
      throw new Error("Migration role posture is not approved");
    }
  } catch {
    throw new Error("Meridian migration database role is not authorized");
  }
}

async function createPool(connectionString: string, max: number) {
  const { Pool } = await import("pg");
  const pool = new Pool({ connectionString, max, connectionTimeoutMillis: 5000, statement_timeout: 12000 });
  pool.on("error", (error) => console.error("MERIDIAN: idle database connection error", error.name));
  return pool;
}

export async function postgresDatabase(connectionString: string, options: { max?: number } = {}): Promise<Database> {
  const pool = await createPool(connectionString, options.max ?? 8);
  const readiness = new WeakMap<PoolClient, Promise<void>>();
  pool.on("connect", (client: PoolClient) => { readiness.set(client, checkRuntimeConnection(client)); });
  const acquire = async () => {
    let client: PoolClient;
    try { client = await pool.connect(); }
    catch { throw new Error("Meridian runtime database connection failed"); }
    try {
      await (readiness.get(client) ?? checkRuntimeConnection(client));
      return client;
    } catch {
      client.release(true);
      throw new Error("Meridian runtime database readiness check failed");
    }
  };
  const db: Database = {
    async query(sql, values) {
      const client = await acquire();
      try { return await client.query(sql, values); }
      finally { client.release(); }
    },
    async exec(sql) {
      const client = await acquire();
      try { return await client.query(sql); }
      finally { client.release(); }
    },
    async transaction(work) {
      const client = await acquire();
      try {
        await client.query("BEGIN");
        try {
          const result = await work({ query: (sql, values) => client.query(sql, values), exec: (sql) => client.query(sql) });
          await client.query("COMMIT");
          return result;
        } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
      } finally { client.release(); }
    },
    close: () => pool.end(),
  };
  // Readiness is checked before the pool is published to any application caller.
  try {
    const client = await acquire();
    client.release();
    return db;
  } catch (error) {
    await pool.end().catch(() => undefined);
    throw error;
  }
}

/** Open a migration-only connection; it does not migrate until applyPostgresMigrations is called. */
export async function postgresMigrationDatabase(connectionString: string): Promise<Database> {
  const pool = await createPool(connectionString, 2);
  const readiness = new WeakMap<PoolClient, Promise<void>>();
  pool.on("connect", (client: PoolClient) => { readiness.set(client, checkMigrationLogin(client)); });
  const acquire = async () => {
    let client: PoolClient;
    try { client = await pool.connect(); }
    catch { throw new Error("Meridian migration database connection failed"); }
    try { await (readiness.get(client) ?? checkMigrationLogin(client)); return client; }
    catch {
      client.release(true);
      throw new Error("Meridian migration database role is not authorized");
    }
  };
  const runAsSchemaOwner = async <T>(work: (tx: Query) => Promise<T>) => {
    const client = await acquire();
    try {
      await client.query("BEGIN");
      try {
        await client.query(`SET LOCAL ROLE ${schemaOwnerRole}`);
        const { rows: [role] } = await client.query<{ session_user: string; current_user: string }>(
          "SELECT session_user::text AS session_user, current_user::text AS current_user",
        );
        if (role?.session_user !== migrationRole || role.current_user !== schemaOwnerRole) {
          throw new Error("Migration effective role is not approved");
        }
        const result = await work({ query: (sql, values) => client.query(sql, values), exec: (sql) => client.query(sql) });
        await client.query("COMMIT");
        return result;
      } catch (error) { await client.query("ROLLBACK").catch(() => undefined); throw error; }
    } finally { client.release(); }
  };
  const db: Database = {
    query: (sql, values) => runAsSchemaOwner((tx) => tx.query(sql, values)),
    exec: (sql) => runAsSchemaOwner((tx) => tx.exec(sql)),
    transaction: (work) => runAsSchemaOwner(work),
    close: () => pool.end(),
  };
  try {
    const client = await acquire();
    client.release();
    return db;
  } catch (error) {
    await pool.end().catch(() => undefined);
    throw error;
  }
}

/** Applies one ordered migration batch under meridian_schema_owner via the validated migrator login. */
export async function applyPostgresMigrations(db: Database) {
  await db.transaction(async (tx) => {
    const { rows: [role] } = await tx.query<{ session_user: string; current_user: string }>(
      "SELECT session_user::text AS session_user, current_user::text AS current_user",
    );
    if (role?.session_user !== migrationRole || role.current_user !== schemaOwnerRole) {
      throw new Error("Migration effective role is not approved");
    }
    await tx.query("SELECT pg_catalog.pg_advisory_xact_lock($1)", [migrationLock]);
    await tx.exec(`CREATE SCHEMA IF NOT EXISTS meridian AUTHORIZATION ${schemaOwnerRole};`);
    const { rows: [schema] } = await tx.query<{ owner: string }>(`
      SELECT pg_catalog.pg_get_userbyid(app_namespace.nspowner) AS owner
      FROM pg_catalog.pg_namespace app_namespace WHERE app_namespace.nspname = 'meridian'`);
    if (schema?.owner !== schemaOwnerRole) throw new Error("Meridian schema ownership does not match the migration role");

    await tx.query(`REVOKE ALL PRIVILEGES ON SCHEMA meridian FROM PUBLIC, ${runtimeRole}`);
    await tx.query(`GRANT USAGE ON SCHEMA meridian TO ${runtimeRole}`);
    await tx.exec(`ALTER DEFAULT PRIVILEGES FOR ROLE ${schemaOwnerRole} IN SCHEMA meridian
      REVOKE ALL PRIVILEGES ON TABLES FROM PUBLIC, ${runtimeRole};
      ALTER DEFAULT PRIVILEGES FOR ROLE ${schemaOwnerRole} IN SCHEMA meridian
      REVOKE ALL PRIVILEGES ON SEQUENCES FROM PUBLIC, ${runtimeRole};
      ALTER DEFAULT PRIVILEGES FOR ROLE ${schemaOwnerRole}
      REVOKE ALL PRIVILEGES ON FUNCTIONS FROM PUBLIC, ${runtimeRole};
      ALTER DEFAULT PRIVILEGES FOR ROLE ${schemaOwnerRole} IN SCHEMA meridian
      GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${runtimeRole};
      ALTER DEFAULT PRIVILEGES FOR ROLE ${schemaOwnerRole} IN SCHEMA meridian
      GRANT USAGE, SELECT ON SEQUENCES TO ${runtimeRole};`);
    await tx.exec(`CREATE TABLE IF NOT EXISTS meridian.schema_versions (version integer PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now());`);
    const { rows } = await tx.query<{ version: number }>("SELECT version FROM meridian.schema_versions ORDER BY version");
    const currentVersions = rows.map(({ version }) => Number(version));
    const validPrefix = currentVersions.length <= expectedVersions.length
      && currentVersions.every((version, index) => version === expectedVersions[index]);
    if (!validPrefix) throw new Error("Meridian schema migration history is incomplete or unsupported");
    const current = currentVersions.at(-1) ?? 0;
    for (const { version, sql } of migrations) {
      if (version <= current) continue;
      await tx.exec(sql);
      await tx.query("INSERT INTO meridian.schema_versions (version) VALUES ($1)", [version]);
    }
    await tx.query(`REVOKE ALL PRIVILEGES ON ALL TABLES IN SCHEMA meridian FROM PUBLIC, ${runtimeRole}`);
    await tx.query(`GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA meridian TO ${runtimeRole}`);
    await tx.query(`REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA meridian FROM PUBLIC, ${runtimeRole}`);
    await tx.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA meridian TO ${runtimeRole}`);
    await tx.query(`REVOKE ALL PRIVILEGES ON ALL FUNCTIONS IN SCHEMA meridian FROM PUBLIC, ${runtimeRole}`);
    await tx.query(`REVOKE ALL PRIVILEGES ON meridian.schema_versions FROM ${runtimeRole}`);
    await tx.query(`GRANT SELECT ON meridian.schema_versions TO ${runtimeRole}`);
    await tx.query(`REVOKE UPDATE ON ALL SEQUENCES IN SCHEMA meridian FROM ${runtimeRole}`);

    const { rows: [ownership] } = await tx.query<{
      relation_owners_match: boolean; function_owners_match: boolean; type_owners_match: boolean;
    }>(`
      SELECT NOT EXISTS (SELECT 1 FROM pg_catalog.pg_class relation_object
        JOIN pg_catalog.pg_namespace app_namespace ON app_namespace.oid = relation_object.relnamespace
        JOIN pg_catalog.pg_roles owner_role ON owner_role.rolname = $1
        WHERE app_namespace.nspname = 'meridian' AND relation_object.relowner <> owner_role.oid) AS relation_owners_match,
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_proc function_object
        JOIN pg_catalog.pg_namespace app_namespace ON app_namespace.oid = function_object.pronamespace
        JOIN pg_catalog.pg_roles owner_role ON owner_role.rolname = $1
        WHERE app_namespace.nspname = 'meridian' AND function_object.proowner <> owner_role.oid) AS function_owners_match,
        NOT EXISTS (SELECT 1 FROM pg_catalog.pg_type type_object
        JOIN pg_catalog.pg_namespace app_namespace ON app_namespace.oid = type_object.typnamespace
        JOIN pg_catalog.pg_roles owner_role ON owner_role.rolname = $1
        WHERE app_namespace.nspname = 'meridian' AND type_object.typowner <> owner_role.oid) AS type_owners_match`, [schemaOwnerRole]);
    if (!ownership?.relation_owners_match || !ownership.function_owners_match || !ownership.type_owners_match) {
      throw new Error("Meridian application objects are not owned by the schema owner");
    }
  });
}

export function backendAvailable(env: DeploymentEnvironment = process.env) {
  return !!env.DATABASE_URL || env.MERIDIAN_DB_MODE === "embedded" || env.NODE_ENV === "development";
}
export function signupAllowed(env: DeploymentEnvironment = process.env) {
  if (isNonProductionVercelDeployment(env) || !backendAvailable(env)) return false;
  if (env.DATABASE_URL) return env.MERIDIAN_ALLOW_SIGNUP === "1";
  return env.MERIDIAN_ALLOW_SIGNUP !== "0";
}

// Hold a single embedded instance per server process, including during development refreshes.
const state = globalThis as typeof globalThis & { meridianDatabase?: Promise<Database> };
export function getDatabase(options: { max?: number } = {}) {
  if (!state.meridianDatabase) {
    if (!backendAvailable()) throw new Error("Meridian backend is not configured");
    const task = process.env.DATABASE_URL
      ? postgresDatabase(process.env.DATABASE_URL, options)
      : embeddedDatabase(resolve(/* turbopackIgnore: true */ process.env.MERIDIAN_DATA_DIR ?? ".local/meridian-db"));
    state.meridianDatabase = task.catch((error) => { delete state.meridianDatabase; throw error; });
  }
  return state.meridianDatabase;
}
