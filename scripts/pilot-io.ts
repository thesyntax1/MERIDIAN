import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export async function readBounded(path: string, limit: number, { regularOnly = false } = {}) {
  if (regularOnly && !(await lstat(path)).isFile()) throw new Error(`Normal dosya gerekli; sembolik bağlantı kullanılmaz: ${path}`);
  const flags = regularOnly ? constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0) : "r";
  const file = await open(path, flags);
  try {
    const info = await file.stat();
    if (!info.isFile() || info.size > limit) throw new Error(`Dosya sınırı aşıldı veya normal dosya değil: ${path}`);
    const bytes = Buffer.alloc(info.size + 1);
    let length = 0;
    while (length < bytes.length) {
      const { bytesRead } = await file.read(bytes, length, bytes.length - length, length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    if (length !== info.size) throw new Error(`Okuma sırasında dosya değişti: ${path}`);
    return decoder.decode(bytes.subarray(0, length));
  } finally { await file.close(); }
}

export async function writeSamples(dir: string, files: { name: string; csv: string }[]) {
  await mkdir(dir, { recursive: true, mode: 0o700 });
  if ((await readdir(dir)).length) throw new Error("Örnekler için boş bir dizin seçin; mevcut dosyaların üzerine yazılmaz.");
  for (const { name, csv } of files) await writeFile(join(dir, name), csv, { mode: 0o600, flag: "wx" });
}
