import { auditView, calculateAudit } from "../../lib/ledger/audit";
import { auditFilename, auditOptions, auditScope } from "../../lib/ledger/audit-query";
import { auditCsv } from "../../lib/ledger/audit-export";
import { orderVersion } from "../../lib/ledger/orders";
import type { SessionIdentity } from "../auth";
import { readSnapshot, type Database } from "../database";
import { ledgerHead, validatedBook } from "./store";

export async function readLedgerAudit(db: Database, identity: SessionIdentity, search: URLSearchParams) {
  const opts = auditOptions(search);
  return readSnapshot(db, async (tx) => {
    const head = await ledgerHead(tx, identity);
    const book = await validatedBook(tx, identity, orderVersion(opts.common.version, head));
    const today = new Date().toISOString().slice(0, 10);
    const scope = auditScope(opts, head, { from: book.rows[0]?.event.date ?? today, to: book.rows.at(-1)?.event.date ?? today });
    const data = calculateAudit(book, scope, opts.baseline);
    return opts.format === "csv" ? { format: "csv" as const, csv: auditCsv(data, opts.lane, { workspace: identity.workspace.id }), filename: auditFilename(scope, {}) }
      : { format: "json" as const, view: auditView(data, head, opts.lane, opts.page, opts.followPage) };
  });
}
