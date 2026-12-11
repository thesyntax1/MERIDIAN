"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { scopedClient, WorkspaceRequestError } from "../workspace-client";
import { useWorkspace } from "../workspace";

type Receipt = { id: string; revision: number; replay: boolean };
// Within a form, an unchanged retry reuses the key even if the previous response was lost.
export function useTrialMutation(workspace: string) {
  const { invalidateWorkspace } = useWorkspace();
  const client = useMemo(() => scopedClient(workspace, invalidateWorkspace), [workspace, invalidateWorkspace]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; conflict: boolean } | null>(null);
  const active = useRef<AbortController | null>(null);
  const attempted = useRef<{ signature: string; requestId: string } | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  async function submit(body: Record<string, unknown>, onSuccess: (receipt: Receipt) => void) {
    if (active.current) return;
    const signature = JSON.stringify(body);
    if (attempted.current?.signature !== signature) attempted.current = { signature, requestId: crypto.randomUUID() };
    const request = new AbortController();
    active.current = request;
    setError(null); setBusy(true);
    try {
      const receipt: Receipt = await (await client("decision-trials", { signal: request.signal, body: { ...body, requestId: attempted.current.requestId } })).json();
      if (!request.signal.aborted) onSuccess(receipt);
    } catch (e) {
      if (!request.signal.aborted) setError({ message: e instanceof WorkspaceRequestError ? e.message : "İşlem doğrulanamadı. Aynı girdilerle yeniden deneyebilirsiniz.", conflict: e instanceof WorkspaceRequestError && e.status === 409 });
    } finally {
      active.current = null;
      if (!request.signal.aborted) setBusy(false);
    }
  }
  return { submit, error, busy };
}
