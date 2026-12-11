import { CostPlanError, costPlanRules, prepareCosts, readCostCommand, type CostPreview, type CostSaved } from "../../lib/growth/cost-plan";
import { badGrowth, growthContext, growthOptions, growthTools, type GrowthTool } from "../../lib/growth/query";
import { growthReport } from "../../lib/growth/report";
import { orderVersion } from "../../lib/ledger/orders";
import { recordedImpact } from "../../lib/ledger/profit";
import { istanbulDay } from "../../lib/purchases/model";
import { hash, type SessionIdentity } from "../auth";
import { readSnapshot, type Database } from "../database";
import { commitLedger, ledgerHead, previewLedger, validatedBook } from "./store";

export async function readGrowth(db: Database, identity: SessionIdentity, search: URLSearchParams) {
  const view = search.get("view") as GrowthTool;
  if (search.getAll("view").length !== 1 || !growthTools.includes(view)) return badGrowth("Geçerli bir büyüme masası seçin.");
  const q = new URLSearchParams(search); q.delete("view");
  const opts = growthOptions(view, q);
  return readSnapshot(db, async (tx) => {
    const head = await ledgerHead(tx, identity), book = await validatedBook(tx, identity, orderVersion(opts.scope?.version ?? null, head));
    const to = book.rows.at(-1)?.event.date ?? istanbulDay(), from = book.rows[0]?.event.date ?? to;
    const cut = book.rows.findLast(({ event }) => view === "portfolio" ? recordedImpact(event) !== null : event.kind === "sale")?.event.date ?? to;
    return growthReport(book, growthContext(opts, head, { from, to }, cut), opts, { workspace: identity.workspace.id });
  });
}
export async function costCommand(db: Database, identity: SessionIdentity, raw: unknown, today = istanbulDay()): Promise<{ action: "preview"; plan: CostPreview } | { action: "commit"; saved: CostSaved }> {
  const input = readCostCommand(raw), { scope } = input;
  const { files, digest, fingerprint, preview } = await readSnapshot(db, async (tx) => {
    if (await ledgerHead(tx, identity) !== scope.version) throw new CostPlanError(409, "Defter sürümü değişti. Güncel maliyet kuyruğunu açıp belgeyi yeniden kontrol edin.");
    const book = await validatedBook(tx, identity, scope.version);
    const plan = prepareCosts(book, input, today, ({ channel, id }) => `GCOGS-${hash(JSON.stringify([channel, id]))}`);
    const files = [plan.upload], candidate = await previewLedger(tx, identity, { files });
    if (candidate.added !== input.entries.length || candidate.duplicates) throw new CostPlanError(409, "Seçili satırların tamamı yeni değil. Güncel kuyruğu kontrol edin.");
    // Entitlement comes from the session; this hash binds the exact approved document, dates, amount and workspace cut.
    const fingerprint = hash(JSON.stringify([costPlanRules, identity.workspace.id, scope, candidate.digest]));
    return { files, digest: candidate.digest, fingerprint, preview: plan.preview };
  });
  if (input.action === "preview") return { action: "preview", plan: { ...preview, fingerprint } };
  if (input.fingerprint !== fingerprint) throw new CostPlanError(409, "Belge veya satırlar ön izlemeden sonra değişti. Yeniden doğrulayın.");
  // The shared ledger writer serializes the version check with every import, so parallel COGS cannot slip in between verification and commit.
  const result = await commitLedger(db, identity, { files, baseVersion: scope.version, digest });
  if (!result.receipt) throw new CostPlanError(409, "Bu kayıtlar yeni değil. Güncel maliyet kuyruğunu açın.");
  return { action: "commit", saved: { version: result.version, file: files[0].name, count: result.receipt.count } };
}
