"use client";

import { useEffect, useRef, useState } from "react";
import type { MeetingExport } from "@/lib/meetings/export";
import { meetingApi } from "@/lib/meetings/location";
import { readMeetingCommand, type MeetingDetail } from "@/lib/meetings/model";
import type { MeetingList } from "@/lib/meetings/view";
import type { PacketView } from "@/lib/reviews/packet";
import { packetApi } from "@/lib/reviews/packet-location";
import { useWorkspace } from "../workspace";
import { scopedClient } from "../workspace-client";

export type Receipt = { id: string; revision: number; replay: boolean };
export type MeetingRead = MeetingList | MeetingDetail | MeetingExport;
export const meetingErrorText = (e: unknown) => e instanceof Error ? e.message : "Oturum işlemi tamamlanamadı.";
export async function demoMeeting(q: URLSearchParams): Promise<MeetingRead> {
  const { readMeetingSample } = await import("@/lib/meetings/sample");
  return readMeetingSample(q);
}
async function demoPacket(q: URLSearchParams): Promise<PacketView> {
  const { readReviewPacketSample } = await import("@/lib/reviews/packet-sample");
  const p = await readReviewPacketSample(q);
  if (p.kind !== "packet") throw new Error("Sabit paket gündem için okunamadı.");
  return p;
}
type Result<T> = { key: string; view?: T; error?: string };
export function useMeetingRead<T extends MeetingDetail | MeetingList | PacketView>(resource: "meeting" | "packet", search: string, workspace?: string) {
  const { invalidateWorkspace } = useWorkspace(), [attempt, setAttempt] = useState(0), [state, setState] = useState<Result<T>>({ key: "" });
  const key = `${resource}:${workspace ?? "demo"}:${attempt}:${search}`;
  useEffect(() => {
    const task = new AbortController(), { signal } = task;
    const load = workspace ? scopedClient(workspace, invalidateWorkspace)(`${resource === "meeting" ? meetingApi : packetApi}?${search}`, { signal }).then((r) => r.json())
      : resource === "meeting" ? demoMeeting(new URLSearchParams(search)) : demoPacket(new URLSearchParams(search));
    load.then((view) => { if (!signal.aborted) setState({ key, view }); }).catch((e) => { if (!signal.aborted) setState({ key, error: meetingErrorText(e) }); });
    return () => task.abort();
  }, [key, resource, search, workspace, invalidateWorkspace]);
  return { pending: key !== state.key, view: key === state.key ? state.view : undefined, error: key === state.key ? state.error : undefined, reload: () => setAttempt((n) => n + 1) };
}

export function useMeetingWriter(workspace: string | undefined, saved: (r: Receipt) => void) {
  const { invalidateWorkspace } = useWorkspace(), [state, setState] = useState<{ busy?: boolean; done?: boolean; error?: string }>({});
  const job = useRef<AbortController | null>(null), last = useRef<{ body: string; requestId: string } | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  const write = async (body: Record<string, unknown>) => {
    if (!workspace || state.done || job.current) return;
    const encoded = JSON.stringify(body);
    try {
      if (last.current?.body !== encoded) last.current = { body: encoded, requestId: crypto.randomUUID() };
      const request = { ...body, requestId: last.current.requestId };
      readMeetingCommand(request);
      const task = new AbortController(); job.current = task; setState({ busy: true });
      const r = await scopedClient(workspace, invalidateWorkspace)(meetingApi, { signal: task.signal, body: request });
      const result = await r.json() as Receipt;
      if (!task.signal.aborted) { setState({ done: true }); saved(result); }
    } catch (e) { if (!job.current?.signal.aborted) setState({ error: meetingErrorText(e) }); }
    finally { job.current = null; }
  };
  return { ...state, write };
}