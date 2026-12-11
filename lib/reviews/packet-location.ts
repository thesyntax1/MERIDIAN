import type { DecisionBoundary } from "../decision/location";
import { compareText, maxLedgerEvents } from "../ledger/model";
import type { LedgerEvent } from "../ledger/model";
import { differenceSourceAnchor, exampleBankReviewId, exampleEarlyReviewId, exampleLateReviewId, exampleReviewId, exampleWebReviewId, reviewHref, reviewPath } from "./location";
import { badReview, reviewId, reviewLimits } from "./model";

export const packetApi = "close-review-packet";
export const packetIndexAnchor = "paket-dayanak-indeksi";
export const packetLimits = { files: 8, page: 12 } as const;
export const packetIndexFilters = ["all", "shared", "mixed"] as const;
export type PacketIndexFilter = typeof packetIndexFilters[number];
export type PacketPin = { id: string; revision: number };
export type PacketCut = { version: number; pins: readonly PacketPin[] };
export type PacketLocation = PacketCut & { index?: PacketIndexFilter; q?: string; page?: number };
const exampleCut = { version: 2, pins: [
  { id: exampleReviewId, revision: 2 }, { id: exampleWebReviewId, revision: 1 }, { id: exampleEarlyReviewId, revision: 2 },
  { id: exampleBankReviewId, revision: 1 }, { id: exampleLateReviewId, revision: 2 },
] } satisfies PacketCut;
const ordered = (pins: readonly PacketPin[]) => [...pins].sort((a, b) => compareText(a.id, b.id));

export function packetParams(cut?: PacketLocation) {
  const q = new URLSearchParams({ packet: "1" });
  if (!cut) return q;
  q.set("version", String(cut.version));
  for (const { id, revision } of ordered(cut.pins)) q.append("pin", `${id}:${revision}`);
  if (cut.index && cut.index !== "all") q.set("index", cut.index);
  if (cut.q) q.set("q", cut.q);
  if ((cut.page ?? 1) > 1) q.set("page", String(cut.page));
  return q;
}
export function packetHref(boundary: DecisionBoundary, cut?: PacketLocation) {
  const q = packetParams(cut);
  if (boundary.workspace) q.set("workspace", boundary.workspace);
  else q.set("demo", "1");
  return `${reviewPath}?${q}`;
}
export const packetHome = (boundary: DecisionBoundary) => packetHref(boundary, boundary.demo ? exampleCut : undefined);
type ProofLocation = { record: Pick<LedgerEvent, "kind" | "channel" | "id">; change: "imported" | "context"; page: number };
export const packetProofHref = (boundary: DecisionBoundary, pin: PacketPin, version: number, proof?: ProofLocation) =>
  reviewHref(boundary, { ...pin, target: { version }, change: proof?.change, page: proof?.page }) + (proof ? `#${differenceSourceAnchor(proof.record)}` : "");

function count(raw: string | null, max: number) {
  if (!raw || !/^[1-9]\d{0,4}$/.test(raw) || Number(raw) > max) return badReview("Paket sürümü, revizyonu veya sayfası geçersiz.");
  return Number(raw);
}
export function packetOptions(q: URLSearchParams) {
  const raw = q.getAll("pin");
  if (!raw.length || raw.length > packetLimits.files) return badReview(`Paket için 1–${packetLimits.files} sabit dosya revizyonu seçin.`);
  for (const k of new Set(q.keys())) {
    if (!["packet", "version", "pin", "index", "q", "page", "format"].includes(k) || (k !== "pin" && q.getAll(k).length !== 1)) return badReview("Geçersiz veya tekrarlı paket alanı.");
  }
  if (q.has("packet") && q.get("packet") !== "1") return badReview("Geçerli bir inceleme paketi bağlantısı seçin.");
  const pins = ordered(raw.map((item) => {
    const [id, revision, extra] = item.split(":");
    if (extra !== undefined || revision === undefined) return badReview("Her paket dosyasında bir revizyon sabitleyin.");
    return { id: reviewId(id), revision: count(revision, reviewLimits.revisions) };
  }));
  if (new Set(pins.map((p) => p.id)).size !== pins.length) return badReview("Aynı dosyayı pakete yalnız bir kez ekleyin.");
  const version = count(q.get("version"), maxLedgerEvents), page = count(q.get("page") ?? "1", Math.ceil(maxLedgerEvents / packetLimits.page));
  const index = (q.get("index") ?? "all") as PacketIndexFilter, text = (q.get("q") ?? "").trim().normalize("NFC"), format = q.get("format") ?? "json";
  if (!packetIndexFilters.includes(index) || (format !== "json" && format !== "zip")) return badReview("Geçerli bir dayanak filtresi ve paket biçimi seçin.");
  if ([...text].length > 80 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(text)) return badReview("Paket araması en çok 80 geçerli karakter olabilir.");
  return { cut: { version, pins } satisfies PacketCut, index, q: text, page, format } as const;
}
export type PacketOptions = ReturnType<typeof packetOptions>;
export const packetFilename = (cut: PacketCut, seal: string, boundary: DecisionBoundary) => `meridian-inceleme-paketi-${boundary.demo ? "ornek-" : ""}v${cut.version}-${seal.slice(0, 12)}.zip`;
