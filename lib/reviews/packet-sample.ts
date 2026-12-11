import { controlSampleBook } from "../control/sample";
import { ReviewError } from "./model";
import { buildReviewPacket } from "./packet";
import { packetResponse } from "./packet-export";
import { packetOptions, type PacketCut } from "./packet-location";
import { digest, readSamplePins, reviewSampleHead } from "./sample";

export async function loadReviewPacketSample(cut: PacketCut) {
  if (cut.version > reviewSampleHead) throw new ReviewError(404, "Bu sabit örnek defter sürümü bulunamadı.");
  return buildReviewPacket(controlSampleBook(cut.version), cut, await readSamplePins(cut.pins), { demo: true }, digest);
}
export async function readReviewPacketSample(params: URLSearchParams) {
  const options = packetOptions(params);
  return packetResponse(await loadReviewPacketSample(options.cut), options, { demo: true }, digest);
}
