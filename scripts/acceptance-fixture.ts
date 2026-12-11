import { readFile } from "node:fs/promises";
import { acceptanceEvidence, acceptanceName, readAcceptance } from "../lib/ledger/acceptance";
import { sampleFiles } from "../lib/ledger/sample";
import { sha256 } from "./pilot-io";

export async function acceptanceFixture() {
  // This known synthetic fixture has one line per record. Do not use line splitting for arbitrary CSV exports.
  const ledger = sampleFiles.map(({ kind, name, csv }) => ({ kind, name, csv: csv.split("\n").filter((line) => !line.includes(",2026-11-18,")).join("\n") }));
  const fixtures = new URL("../fixtures/finance/seller-acceptance/", import.meta.url);
  const files = await Promise.all(["controls.json", "payment-order.json"].map(async (name) => ({ name, csv: await readFile(new URL(name, fixtures), "utf8") })));
  const plan = readAcceptance(JSON.parse(await readFile(new URL(acceptanceName, fixtures), "utf8")));
  const inputs = [...ledger, ...files].map(({ name, csv }) => ({ name, sha256: sha256(csv) }));
  const reviewedEvidence = sha256(acceptanceEvidence(plan, inputs));
  return [...ledger, ...files, { name: acceptanceName, csv: `${JSON.stringify({ ...plan, reviewedEvidence }, null, 2)}\n` }];
}
