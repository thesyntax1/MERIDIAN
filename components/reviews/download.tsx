"use client";

import { useEffect, useRef, useState } from "react";
import { CalendarPlus, Download, PackageCheck, RefreshCw } from "lucide-react";
import type { DecisionBoundary } from "@/lib/decision/location";
import { reviewApi } from "@/lib/reviews/location";
import { packetApi } from "@/lib/reviews/packet-location";
import { radarApi } from "@/lib/reviews/radar-location";
import { LedgerErrorNote } from "../ledger/common";
import { downloadBlob, useWorkspace } from "../workspace";
import { scopedClient } from "../workspace-client";

type ExportSource = "review" | "radar-csv" | "radar-ics" | "packet";
const sources = {
  review: { endpoint: reviewApi, format: "csv", type: "text/csv;charset=utf-8", icon: Download },
  "radar-csv": { endpoint: radarApi, format: "csv", type: "text/csv;charset=utf-8", icon: Download },
  "radar-ics": { endpoint: radarApi, format: "ics", type: "text/calendar;charset=utf-8", icon: CalendarPlus },
  packet: { endpoint: packetApi, format: "zip", type: "application/zip", icon: PackageCheck },
} as const;
type DownloadProps = { filename: string; label: string; params: URLSearchParams; boundary: DecisionBoundary; source?: ExportSource; disabled?: boolean; reload?: () => void };

async function sampleDownload(source: ExportSource, params: URLSearchParams) {
  const { type } = sources[source];
  if (source === "packet") {
    const { readReviewPacketSample } = await import("@/lib/reviews/packet-sample"), r = await readReviewPacketSample(params);
    if (r.kind === "packet-zip") return new Blob([r.bytes], { type });
  } else {
    const { readReviewSample, readRadarSample } = await import("@/lib/reviews/sample"), r = source === "review" ? await readReviewSample(params) : await readRadarSample(params);
    if (r.kind === "csv" || r.kind === "radar-export") return new Blob([r.kind === "csv" ? r.csv : r.text], { type });
  }
  throw new Error("Dosya hazırlanamadı.");
}
export function ReviewDownload({ filename, label, params, boundary, source = "review", disabled = false, reload }: DownloadProps) {
  const { invalidateWorkspace } = useWorkspace(), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const task = useRef<AbortController | null>(null), { endpoint, format, icon: Icon } = sources[source];
  useEffect(() => () => task.current?.abort(), []);
  async function save() {
    if (task.current || disabled) return;
    const controller = new AbortController(); task.current = controller; setBusy(true); setError("");
    const request = new URLSearchParams(params); request.set("format", format);
    try {
      const blob = boundary.workspace ? await (await scopedClient(boundary.workspace, invalidateWorkspace)(`${endpoint}?${request}`, { signal: controller.signal })).blob()
        : await sampleDownload(source, request);
      if (!controller.signal.aborted) downloadBlob(filename, blob);
    } catch (err) { if (!controller.signal.aborted) setError(err instanceof Error ? err.message : "Dosya hazırlanamadı."); }
    finally { if (!controller.signal.aborted) { setBusy(false); task.current = null; } }
  }
  return <div className="review-export"><button type="button" className="button button-neutral button-compact" disabled={busy || disabled} onClick={() => void save()}><Icon size={16} /> {busy ? "Hazırlanıyor…" : label}</button>
    {error && <><LedgerErrorNote>{error}</LedgerErrorNote>{reload && <button type="button" className="text-link" onClick={() => { setError(""); reload(); }}><RefreshCw size={14} /> Kuyruğu yeniden oku</button>}</>}</div>;
}
