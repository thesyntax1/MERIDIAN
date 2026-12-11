import { openBook } from "./book";
import { readLedgerPackage } from "./input";
import { orderBoard, orderReadOptions, orderScope } from "./orders";
import { sampleFiles } from "./sample";

const book = openBook(readLedgerPackage(sampleFiles).rows.map((row) => ({ ...row, version: 1 })));
const bounds = { from: book.rows[0].event.date, to: book.rows.at(-1)!.event.date };
export function readExampleOrders(query: URLSearchParams) {
  const options = orderReadOptions(query);
  const scope = orderScope(options, 1, bounds);
  const source = scope.version === 0 ? openBook<typeof book.rows[number]>([]) : book;
  return orderBoard(source, scope, 1, bounds, options);
}
