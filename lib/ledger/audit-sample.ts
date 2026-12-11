import { auditView, calculateAudit } from "./audit";
import { auditOptions, auditScope } from "./audit-query";
import { auditCsv } from "./audit-export";
import { openBook } from "./book";
import { readLedgerPackage } from "./input";
import { sampleFiles } from "./sample";

const book = openBook(readLedgerPackage(sampleFiles).rows.map((row) => ({ ...row, version: 1 })));
const empty = openBook<typeof book.rows[number]>([]);
const bounds = { from: book.rows[0].event.date, to: book.rows.at(-1)!.event.date };
export function readExampleAudit(query: URLSearchParams) {
  const opts = auditOptions(query);
  const scope = auditScope(opts, 1, bounds);
  const data = calculateAudit(scope.version === 0 ? empty : book, scope, opts.baseline);
  return opts.format === "csv" ? { csv: auditCsv(data, opts.lane, { demo: true }) } : { view: auditView(data, 1, opts.lane, opts.page, opts.followPage) };
}
