import type { Dataset } from "./commerce";
import type { ImportKind } from "./imports";

export type WorkspaceIdentity = { id: string; name: string; email: string };
export type ImportReceipt = {
  id: string; kind: ImportKind; name: string; sha256: string; canonicalSha256: string;
  count: number; createdAt: string; active: boolean;
};
export type WorkspaceSnapshot = { workspace: WorkspaceIdentity; dataset: Dataset; history: ImportReceipt[] };
export type WorkspaceResponse = { snapshot: WorkspaceSnapshot | null; signupAllowed: boolean };
