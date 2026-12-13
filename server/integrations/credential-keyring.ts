import { Buffer } from "node:buffer";

export type CredentialVaultErrorCode =
  | "invalid_scope"
  | "invalid_credentials"
  | "key_unavailable"
  | "connection_unavailable"
  | "credential_unavailable"
  | "credential_conflict"
  | "workspace_scope_mismatch";

/** Safe, value-free errors for credential operations. Never attach raw provider data or crypto errors. */
export class CredentialVaultError extends Error {
  constructor(readonly code: CredentialVaultErrorCode) {
    super(code);
    this.name = "CredentialVaultError";
  }
}

export type CredentialKey = Readonly<{ id: string; material: Buffer }>;

/** Key material must come from outside the application database and callers must zero returned buffers. */
export interface IntegrationCredentialKeyProvider {
  currentKey(): Promise<CredentialKey>;
  keyById(id: string): Promise<Buffer | null>;
}

const keyIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

function parseKeyring(env: Readonly<Record<string, string | undefined>>) {
  const raw = env.MERIDIAN_INTEGRATION_CREDENTIAL_KEYRING;
  const activeId = env.MERIDIAN_INTEGRATION_CREDENTIAL_ACTIVE_KEY_ID;
  if (!raw || raw.length > 8_192 || !activeId || !keyIdPattern.test(activeId)) throw new CredentialVaultError("key_unavailable");
  let parsed: unknown;
  try { parsed = JSON.parse(raw) as unknown; }
  catch { throw new CredentialVaultError("key_unavailable"); }
  if (!isPlainObject(parsed)) throw new CredentialVaultError("key_unavailable");
  const entries = Object.entries(parsed);
  if (entries.length < 1 || entries.length > 32 || entries.some(([id]) => !keyIdPattern.test(id))) {
    throw new CredentialVaultError("key_unavailable");
  }
  const keys = new Map<string, Buffer>();
  try {
    for (const [id, encoded] of entries) {
      if (typeof encoded !== "string" || encoded.length > 128) throw new CredentialVaultError("key_unavailable");
      const material = Buffer.from(encoded, "base64");
      if (material.length !== 32 || material.toString("base64") !== encoded) {
        material.fill(0);
        throw new CredentialVaultError("key_unavailable");
      }
      keys.set(id, material);
    }
    if (!keys.has(activeId)) throw new CredentialVaultError("key_unavailable");
    return { activeId, keys };
  } catch {
    for (const material of keys.values()) material.fill(0);
    throw new CredentialVaultError("key_unavailable");
  }
}

/**
 * Environment adapter for a deployment secret manager. Keep the keyring out of PostgreSQL, source
 * control, logs, and browser-visible configuration. A KMS adapter can implement the same interface.
 */
export class EnvironmentIntegrationCredentialKeyProvider implements IntegrationCredentialKeyProvider {
  constructor(private readonly env: Readonly<Record<string, string | undefined>> = process.env) {}

  async currentKey(): Promise<CredentialKey> {
    const { activeId, keys } = parseKeyring(this.env);
    const selected = keys.get(activeId);
    if (!selected) {
      for (const material of keys.values()) material.fill(0);
      throw new CredentialVaultError("key_unavailable");
    }
    const material = Buffer.from(selected);
    for (const key of keys.values()) key.fill(0);
    return { id: activeId, material };
  }

  async keyById(id: string): Promise<Buffer | null> {
    if (!keyIdPattern.test(id)) throw new CredentialVaultError("key_unavailable");
    const { keys } = parseKeyring(this.env);
    const selected = keys.get(id);
    const material = selected ? Buffer.from(selected) : null;
    for (const key of keys.values()) key.fill(0);
    return material;
  }
}
