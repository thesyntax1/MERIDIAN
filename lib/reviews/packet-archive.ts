import { packetMembers, type PacketMember } from "./packet-contract";

const MiB = 1024 * 1024;
export const archiveLimits = { zip: 16 * MiB, expanded: 48 * MiB } as const;
const limits = { "OKU.md": 16_384, "manifest.json": 16_384, "dosyalar.csv": 32_768, "yedi-kontrol.csv": 32_768,
  "dayanak-indeksi.csv": 36 * MiB, "iliskiler.csv": 12 * MiB };
export type ArchiveName = PacketMember | "manifest.json";
export type ArchiveFailure = "size" | "zip" | "checksum" | "schema" | "graph" | "browser";
export class PacketArchiveError extends Error {
  constructor(readonly code: ArchiveFailure, message: string) { super(message); this.name = "PacketArchiveError"; }
}
const invalidZip = () => new PacketArchiveError("zip", "Geçerli bir MERIDIAN inceleme ZIP’i gerekli. Düz altı dosyalı arşiv bekleniyor.");
const invalidSize = () => new PacketArchiveError("size", "ZIP boyut sınırı aşıldı (16 MiB dosya, 48 MiB açılmış içerik).");
const browserSupport = () => new PacketArchiveError("browser", "Arşiv doğrulaması için güncel bir tarayıcı ve güvenli bağlantı kullanın.");
const expectedNames: readonly string[] = [...packetMembers, "manifest.json"];
const sizeOf = (name: ArchiveName) => limits[name];
type Entry = { name: ArchiveName; start: number; end: number; header: number; size: number; method: number; crc: number };
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let i = 0; i < 8; i++) n = (n & 1 ? 0xedb88320 : 0) ^ (n >>> 1);
  return n;
});
function crc32(bytes: Uint8Array) {
  let crc = -1;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 255] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

/** Read only the flat v1 packet shape. No filesystem extraction, path traversal, ZIP64, descriptors or encryption. */
function directory(zip: Uint8Array<ArrayBuffer>) {
  const last = zip.length - 22;
  if (zip.length > archiveLimits.zip) throw invalidSize();
  if (last < 0) throw invalidZip();
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const short = (i: number) => view.getUint16(i, true), word = (i: number) => view.getUint32(i, true);
  if (word(last) !== 0x06054b50 || word(last + 4) !== 0 || short(last + 8) !== expectedNames.length || short(last + 10) !== expectedNames.length || short(last + 20) !== 0) throw invalidZip();
  const central = word(last + 16);
  if (central > last || word(last + 12) !== last - central) throw invalidZip();
  const entries = new Map<ArchiveName, Entry>();
  let at = central, total = 0;
  while (at < last) {
    if (at + 46 > last || word(at) !== 0x02014b50 || entries.size >= expectedNames.length) throw invalidZip();
    const flags = short(at + 8), method = short(at + 10), crc = word(at + 16), compressed = word(at + 20), size = word(at + 24), nameLength = short(at + 28);
    const attrs = word(at + 38), type = (attrs >>> 16) & 0xf000, header = word(at + 42), next = at + 46 + nameLength;
    if ((method !== 8 && method !== 0) || (flags & ~(method === 8 ? 0x806 : 0x800)) || !compressed || !size || (!method && compressed !== size) || nameLength < 4 || nameLength > 24 || next > last ||
      short(at + 30) !== 0 || short(at + 32) !== 0 || short(at + 34) !== 0 || (attrs & 16) || (type && type !== 0x8000)) throw invalidZip();
    const name = String.fromCharCode(...zip.subarray(at + 46, next)) as ArchiveName;
    if (!expectedNames.includes(name) || entries.has(name)) throw invalidZip();
    if (size > sizeOf(name) || (total += size) > archiveLimits.expanded) throw invalidSize();
    const start = header + 30 + nameLength, end = start + compressed;
    if (end > central || word(header) !== 0x04034b50 || short(header + 6) !== flags || short(header + 8) !== method || word(header + 14) !== crc ||
      word(header + 18) !== compressed || word(header + 22) !== size || short(header + 26) !== nameLength || short(header + 28) !== 0 ||
      !zip.subarray(header + 30, start).every((b, i) => b === name.charCodeAt(i))) throw invalidZip();
    entries.set(name, { name, start, end, header, size, method, crc });
    at = next;
  }
  if (entries.size !== expectedNames.length) throw invalidZip();
  let edge = 0;
  for (const e of [...entries.values()].sort((a, b) => a.header - b.header)) {
    if (e.header !== edge) throw invalidZip();
    edge = e.end;
  }
  if (edge !== central) throw invalidZip();
  return entries;
}

async function unpack(input: Uint8Array<ArrayBuffer>, entry: Entry, signal?: AbortSignal) {
  signal?.throwIfAborted();
  if (entry.method === 0) return input;
  let deflate: DecompressionStream;
  try { deflate = new DecompressionStream("deflate-raw"); }
  catch { throw browserSupport(); }
  // Supply small chunks so even a dishonest expansion cannot inflate the full input at once.
  let offset = 0;
  const source = new ReadableStream<Uint8Array<ArrayBuffer>>({ pull(controller) {
    if (offset === input.length) { controller.close(); return; }
    const next = Math.min(input.length, offset + 4096);
    controller.enqueue(input.subarray(offset, next)); offset = next;
  } });
  const reader = source.pipeThrough(deflate).getReader(), out = new Uint8Array(entry.size);
  try {
    let length = 0;
    for (;;) {
      signal?.throwIfAborted();
      const data = await reader.read();
      if (data.done) break;
      if (length + data.value.length > out.length) throw invalidSize();
      out.set(data.value, length); length += data.value.length;
    }
    if (length !== out.length) throw invalidZip();
    return out;
  } catch (e) {
    signal?.throwIfAborted();
    if (e instanceof PacketArchiveError) throw e;
    throw invalidZip();
  } finally { await reader.cancel().catch(() => undefined); reader.releaseLock(); }
}

export function openPacketArchive(zip: Uint8Array<ArrayBuffer>, signal?: AbortSignal) {
  const entries = directory(zip);
  return {
    size(name: ArchiveName) { return entries.get(name)!.size; },
    async read(name: ArchiveName) {
      const e = entries.get(name)!;
      const bytes = await unpack(zip.subarray(e.start, e.end), e, signal);
      if (crc32(bytes) !== e.crc) throw new PacketArchiveError("checksum", `${name}: ZIP bütünlük kontrolü eşleşmedi.`);
      return bytes;
    },
  };
}

export async function archiveSha(bytes: Uint8Array<ArrayBuffer>) {
  if (!globalThis.crypto?.subtle) throw browserSupport();
  const result = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(result, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
