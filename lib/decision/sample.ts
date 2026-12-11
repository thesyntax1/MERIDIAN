import { openBook } from "../ledger/book";
import { readLedgerPackage } from "../ledger/input";
import { sampleFiles } from "../ledger/sample";
import { decisionReport } from "./bridge";
import { decisionOptions, decisionScope, exampleDecisionSku } from "./location";

const book = openBook(readLedgerPackage(sampleFiles).rows.map((row) => ({ ...row, version: 1 })));
const blank = openBook<typeof book.rows[number]>([]);
export const decisionSampleBook = () => book;
export function readExampleDecision(search: URLSearchParams) {
  const opts = decisionOptions(search);
  const scope = decisionScope(opts, 1, book.rows.at(-1)!.event.date);
  return decisionReport(scope.version ? book : blank, scope, 1, search.size ? opts : { ...opts, focus: exampleDecisionSku });
}
