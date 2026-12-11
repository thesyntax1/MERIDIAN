import { decisionSampleBook } from "../decision/sample";
import { growthSampleBook, growthSampleHead } from "../growth/sample";
import { orderVersion } from "../ledger/orders";
import { marketBasis } from "./basis";
import type { BasisPin } from "./basis-location";

export function readSampleMarketBasis(pin: BasisPin) {
  const head = pin.origin === "portfolio" ? growthSampleHead : 1;
  const version = orderVersion(pin.scope.version, head);
  return marketBasis(pin.origin === "portfolio" ? growthSampleBook(version) : decisionSampleBook(), pin, head);
}
