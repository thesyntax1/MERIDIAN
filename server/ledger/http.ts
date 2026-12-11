import type { NextRequest } from "next/server";
import { LedgerError } from "../../lib/ledger/model";
import { assertSameOrigin, handleError, json, requestJson, scopedWorkspace } from "../http";

export const ledgerSession = scopedWorkspace;

export async function ledgerInput(request: NextRequest) {
  assertSameOrigin(request);
  const session = await ledgerSession(request);
  const input = await requestJson(request, 3_000_000);
  return { ...session, input };
}

export function ledgerFailure(error: unknown) {
  if (error instanceof LedgerError) return json({ error: error.message, code: error.code }, error.code === "conflict" || error.code === "limit" ? 409 : 422);
  return handleError(error);
}
