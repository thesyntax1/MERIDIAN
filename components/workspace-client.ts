export class WorkspaceRequestError extends Error {
  constructor(readonly status: number, message: string) { super(message); this.name = "WorkspaceRequestError"; }
}
export function scopedClient(workspace: string, invalidate: (id: string) => void) {
  return async function request(path: string, init: { signal: AbortSignal; body?: unknown }) {
    const { signal, body } = init;
    const result = await fetch(`/api/workspace/${path}`, { signal, cache: "no-store", headers: { "X-Meridian-Workspace": workspace, ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      ...(body === undefined ? {} : { method: "POST", body: JSON.stringify(body) }) });
    if (!result.ok) {
      if (result.status === 401 && !signal.aborted) invalidate(workspace);
      const data = await result.json().catch(() => undefined);
      throw new WorkspaceRequestError(result.status, typeof data?.error === "string" ? data.error : "İşlem tamamlanamadı.");
    }
    return result;
  };
}
export type WorkspaceClient = ReturnType<typeof scopedClient>;
