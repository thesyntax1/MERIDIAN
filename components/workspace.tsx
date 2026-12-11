"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { getPeriod, makeReport, type ChannelFilter, type Dataset, type WindowDays } from "@/lib/commerce";
import { demo } from "@/lib/demo";
import { importCsv, reportCsv } from "@/lib/csv";
import { makeActions } from "@/lib/actions";
import type { WorkspaceResponse, WorkspaceSnapshot } from "@/lib/contracts";
import type { ImportKind } from "@/lib/imports";

type Detail = { type: "product" | "stock" | "settlement" | "action"; id: string };
const importKey = "meridian.dataset.v1";
const reviewKey = "meridian.reviewed.v1";

export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function downloadCsv(name: string, contents: string) {
  downloadBlob(name, new Blob(["\uFEFF", contents], { type: "text/csv;charset=utf-8" }));
}

class RequestFailure extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}
async function requestError(response: Response) {
  const body = await response.json().catch(() => undefined);
  return new RequestFailure(response.status, typeof body?.error === "string" ? body.error : "Sunucuya ulaşılamadı. Lütfen yeniden deneyin.");
}
async function workspaceRequest<T>(url: string, data: Record<string, unknown>): Promise<T> {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), cache: "no-store" });
  if (!response.ok) throw await requestError(response);
  return response.json();
}

function useWorkspaceState() {
  const [loaded, setLoaded] = useState<{ data: Dataset; name: string } | null>(null);
  const [snapshot, setSnapshot] = useState<WorkspaceSnapshot | null>(null);
  const [signupAllowed, setSignupAllowed] = useState<boolean | null>(null);
  const apiVersion = useRef(0);
  const accountId = useRef<string | null>(null);
  const peerChannel = useRef<BroadcastChannel | null>(null);
  const [days, setDays] = useState<WindowDays>(30);
  const [channel, setChannel] = useState<ChannelFilter>("all");
  const [localReviewed, setLocalReviewed] = useState<string[]>([]);
  const [privateReviewed, setPrivateReviewed] = useState<string[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [toast, setToast] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(importKey);
      if (saved) {
        const record = JSON.parse(saved);
        if (typeof record.csv === "string" && typeof record.name === "string") setLoaded({ data: importCsv(record.csv), name: record.name });
      }
    } catch { /* Unavailable or invalid local storage: fall back to fixtures. */ }
    try {
      const ids = JSON.parse(localStorage.getItem(reviewKey) ?? "[]");
      if (Array.isArray(ids)) setLocalReviewed(ids.filter((item) => typeof item === "string"));
    } catch { /* Reviews are optional local preferences. */ }
  }, []);

  useEffect(() => {
    let controller: AbortController;
    const refresh = () => {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      const expected = apiVersion.current;
      fetch("/api/workspace", { cache: "no-store", signal: current.signal })
        .then(async (response) => response.ok ? response.json() as Promise<WorkspaceResponse> : null)
        .then((data) => {
          if (current.signal.aborted || apiVersion.current !== expected) return;
          if (!data) { setSignupAllowed((prev) => prev ?? false); return; }
          const nextId = data.snapshot?.workspace.id ?? null;
          if (nextId !== accountId.current) {
            accountId.current = nextId;
            setPrivateReviewed([]);
            setDetail(null);
            setDays(30);
            setChannel("all");
          }
          setSnapshot(data.snapshot);
          setSignupAllowed(data.signupAllowed);
        })
        .catch(() => { if (!current.signal.aborted && apiVersion.current === expected) setSignupAllowed((prev) => prev ?? false); });
    };
    const visible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", visible);
    if (typeof BroadcastChannel !== "undefined") {
      peerChannel.current = new BroadcastChannel("meridian-workspace-session-v1");
      peerChannel.current.onmessage = () => refresh();
    }
    refresh();
    return () => {
      controller?.abort();
      document.removeEventListener("visibilitychange", visible);
      peerChannel.current?.close();
      peerChannel.current = null;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 3800);
    return () => clearTimeout(timer);
  }, [toast]);

  const source = snapshot?.dataset ?? loaded?.data ?? demo;
  const isDemo = !loaded && !snapshot;
  const report = useMemo(() => makeReport(source, days, channel), [source, days, channel]);
  const paymentPeriod = useMemo(() => getPeriod(source.paymentDate ?? source.endDate, days), [source, days]);
  const actions = useMemo(() => makeActions(source, report, channel), [source, report, channel]);
  const reviewed = snapshot ? privateReviewed : localReviewed;
  const openActions = actions.filter((action) => !reviewed.includes(action.id));

  const resetPrivateView = useCallback((next: WorkspaceSnapshot | null) => {
    accountId.current = next?.workspace.id ?? null;
    setSnapshot(next);
    setPrivateReviewed([]);
    setDetail(null);
    setDays(30);
    setChannel("all");
  }, []);

  const invalidateWorkspace = useCallback((id: string) => {
    if (accountId.current !== id) return;
    ++apiVersion.current;
    resetPrivateView(null);
    setToast("Oturum süresi doldu. Yeniden oturum açın.");
  }, [resetPrivateView]);

  async function authenticate(action: "register" | "login" | "logout", input: { name?: string; email?: string; password?: string } = {}) {
    const expected = ++apiVersion.current;
    const next = await workspaceRequest<WorkspaceResponse>("/api/workspace", { ...input, action });
    if (apiVersion.current !== expected) return;
    resetPrivateView(next.snapshot);
    setSignupAllowed(next.signupAllowed);
    peerChannel.current?.postMessage("session-changed");
    setToast(action === "logout" ? "Özel çalışma alanı oturumu kapatıldı." : action === "register" ? "Özel çalışma alanı oluşturuldu." : "Özel çalışma alanına geçildi.");
  }

  function expireSession(error: unknown, expected: number) {
    if (apiVersion.current === expected && error instanceof RequestFailure && error.status === 401) {
      resetPrivateView(null);
      setToast("Oturum süresi doldu. Yeniden oturum açın.");
    }
  }

  async function usePrivateCsv(kind: ImportKind, csv: string, name: string) {
    const expected = ++apiVersion.current;
    try {
      const next = await workspaceRequest<{ snapshot: WorkspaceSnapshot; duplicate: boolean }>("/api/workspace/imports", { kind, csv, name });
      if (apiVersion.current !== expected) return;
      setSnapshot(next.snapshot);
      if (!next.duplicate) { setPrivateReviewed([]); setDetail(null); peerChannel.current?.postMessage("data-changed"); }
      setToast(next.duplicate ? "Bu kayıtlar zaten yüklenmiş. Yeni sürüm oluşturulmadı." : "Dosya doğrulandı ve yeni veri sürümü kaydedildi.");
    } catch (error) { expireSession(error, expected); throw error; }
  }

  function useCsv(csv: string, name: string) {
    const data = importCsv(csv);
    let saved = true;
    try {
      localStorage.setItem(importKey, JSON.stringify({ csv, name }));
    } catch { saved = false; }
    try { localStorage.removeItem(reviewKey); } catch { /* no persistent storage */ }
    setLoaded({ data, name });
    setDays(30);
    setChannel("all");
    setLocalReviewed([]);
    setToast(saved ? `${data.entries.length} kayıt içe aktarıldı.` : "Veri yüklendi, ancak yalnızca bu oturumda saklanabiliyor.");
  }

  function resetData() {
    try { localStorage.removeItem(importKey); localStorage.removeItem(reviewKey); } catch { /* no persistent storage */ }
    setLoaded(null);
    setDays(30);
    setChannel("all");
    setLocalReviewed([]);
    setToast("Örnek veri setine dönüldü.");
  }

  function toggleReviewed(id: string) {
    const wasReviewed = reviewed.includes(id);
    const next = wasReviewed ? reviewed.filter((value) => value !== id) : [...reviewed, id];
    if (snapshot) setPrivateReviewed(next);
    else {
      setLocalReviewed(next);
      try { localStorage.setItem(reviewKey, JSON.stringify(next)); } catch { /* no persistent storage */ }
    }
    setToast(wasReviewed ? "Aksiyon yeniden açıldı." : "Aksiyon incelendi olarak işaretlendi.");
  }

  async function exportReport() {
    const name = `meridian-${report.period.start}-${report.period.end}.csv`;
    if (!snapshot) {
      downloadCsv(name, reportCsv(report));
      setToast("Kâr raporu indirildi.");
      return;
    }
    const revision = snapshot.history.find((item) => item.kind === "sales" && item.active)?.id;
    if (!revision || exporting) return;
    const expected = apiVersion.current;
    setExporting(true);
    try {
      const params = new URLSearchParams({ revision, days: String(days), channel });
      const response = await fetch(`/api/workspace/report?${params}`, { cache: "no-store" });
      if (!response.ok) throw await requestError(response);
      const file = await response.blob();
      if (apiVersion.current !== expected) return;
      downloadBlob(name, file);
      setToast("Sürüme bağlı kâr raporu indirildi.");
    } catch (error) {
      expireSession(error, expected);
      if (apiVersion.current === expected) setToast(error instanceof Error ? error.message : "Rapor indirilemedi.");
    } finally { setExporting(false); }
  }

  return { source, days, setDays, channel, setChannel, report, paymentPeriod, actions, openActions, isDemo, snapshot, signupAllowed, authenticate, invalidateWorkspace, importName: loaded?.name, useCsv, usePrivateCsv, resetData, reviewed, toggleReviewed, detail, setDetail, toast, setToast, exportReport, exporting };
}

const Workspace = createContext<ReturnType<typeof useWorkspaceState> | null>(null);

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const state = useWorkspaceState();
  return <Workspace.Provider value={state}>{children}</Workspace.Provider>;
}

export function useWorkspace() {
  const state = useContext(Workspace);
  if (!state) throw new Error("WorkspaceProvider required");
  return state;
}
