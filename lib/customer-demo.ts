import { openBook } from "./ledger/book";
import { readLedgerPackage } from "./ledger/input";
import { sampleFiles } from "./ledger/sample";
import { customerBoard, type CustomerSelection } from "./customer";

const book = openBook(readLedgerPackage(sampleFiles).rows);
export function demoCustomerBoard(selection: CustomerSelection = { days: 14, channel: "all" }) {
  return customerBoard(book, { ...selection, version: 1, head: 1, today: "2026-11-18", history: [] });
}
