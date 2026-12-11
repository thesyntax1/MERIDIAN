import { expansionHref, marketBasisDays, marketPin, type BasisOrigin } from "@/lib/expansion/basis-location";
import type { DecisionBoundary, SkuAnchor } from "@/lib/decision/location";
import type { LedgerScope } from "@/lib/ledger/contracts";
import { TextLink } from "../ui";

export function MarketBasisLink({ origin, boundary, scope, focus }: { origin: BasisOrigin; boundary: DecisionBoundary; scope: LedgerScope; focus: SkuAnchor }) {
  const pin = marketPin(origin, { ...scope, channel: focus.channel }, focus.sku);
  return pin ? <TextLink href={expansionHref(pin, boundary)}>Pazar açılımında maliyeti incele</TextLink>
    : <small className="card-note">Pazar açılımına geçmek için en çok {marketBasisDays} günlük sabit bir kesim seçin.</small>;
}
