import type { DecisionBoundary } from "../decision/location";
import { exampleBankReviewId, exampleLateReviewId, exampleReviewId } from "./location";
import { reviewId } from "./model";
import { packetOptions, packetParams, type PacketCut } from "./packet-location";

export const workbenchPath = "/paket-atolyesi";
export type PacketCandidate = { cut: PacketCut; boundary: DecisionBoundary };
export function workbenchHref(side?: PacketCandidate) {
  if (!side) return workbenchPath;
  const q = packetParams(side.cut);
  q.delete("packet");
  if (side.boundary.workspace) q.set("workspace", side.boundary.workspace);
  else q.set("demo", "1");
  return `${workbenchPath}?${q}`;
}

export function readPacketCandidate(p: URLSearchParams): PacketCandidate | null {
  if (!p.size) return null;
  const workspace = p.get("workspace"), demo = p.get("demo");
  const onlyOneMode = workspace !== null ? demo === null && p.getAll("workspace").length === 1 : demo === "1" && p.getAll("demo").length === 1;
  if (!onlyOneMode || p.has("packet") || p.has("format") || p.has("q") || p.has("page") || p.has("index")) throw new Error("Geçerli bir sabit paket bağlantısı gerekli.");
  const q = new URLSearchParams(p);
  q.delete("demo"); q.delete("workspace");
  return { cut: packetOptions(q).cut, boundary: workspace === null ? { demo: true } : { workspace: reviewId(workspace) } };
}

const examplePins = [{ id: exampleReviewId, revision: 2 }, { id: exampleBankReviewId, revision: 1 }, { id: exampleLateReviewId, revision: 2 }];
const before = { version: 2, pins: examplePins } satisfies PacketCut;
export const workshopSamples = {
  progress: [{ ...before, version: 1 }, before],
  adoption: [before, { ...before, pins: examplePins.map((p) => p.id === exampleBankReviewId ? { ...p, revision: 2 } : p) }],
} as const satisfies Record<string, readonly [PacketCut, PacketCut]>;
