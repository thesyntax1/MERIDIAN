import { packetParams, type PacketCut } from "./packet-location";
import { readReviewPacketSample } from "./packet-sample";

export async function workshopDemoZip(cut: PacketCut) {
  const q = packetParams(cut); q.set("format", "zip");
  const result = await readReviewPacketSample(q);
  if (result.kind !== "packet-zip") throw new Error("Örnek ZIP hazırlanamadı.");
  return result;
}
