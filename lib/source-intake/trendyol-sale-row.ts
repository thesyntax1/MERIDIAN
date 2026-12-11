import { isLedgerDate } from "../ledger/model";
import { isTrendyolId, jsonObject, jsonScalarText } from "../ledger/trendyol-json";
import { parseSourceMoney } from "./money";

export type SalePeriod = { sellerId: string; fromMillis: string; untilMillis: string };
type SaleDate = { millis: string; istanbulDay: string };
type RejectField = (code: string, field?: string) => never;

export type TrendyolSaleRow = {
  statementId: string;
  sellerId: string;
  orderNumber: string;
  shipmentPackageId: string;
  paymentOrderId: string | null;
  transactionDate: SaleDate;
  paymentDate: SaleDate | null;
  debtOriginal: string;
  creditOriginal: string;
  creditMinor: bigint;
  // Source evidence only, never used to derive a commission or payout total.
  commissionAmountOriginal: string | null;
  sellerRevenueOriginal: string | null;
};

const localDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });

export function saleIdentifier(value: unknown, field: string, reject: RejectField): string {
  const text = jsonScalarText(value);
  if (!isTrendyolId(text)) reject("invalid_int64", field);
  return text;
}

export function saleDate(value: unknown, field: string, reject: RejectField): SaleDate {
  const millis = jsonScalarText(value);
  if (!/^[1-9]\d{11,12}$/.test(millis)) reject("invalid_millis", field);
  const istanbulDay = localDay.format(new Date(Number(millis)));
  if (!isLedgerDate(istanbulDay)) reject("invalid_millis", field);
  return { millis, istanbulDay };
}

/** The same narrow TR/TRY Sale row contract for both the single-page and paired-page rehearsals. */
export function readTrendyolSaleRow(value: unknown, scope: SalePeriod, reject: RejectField): TrendyolSaleRow {
  const row = jsonObject(value);
  if (!row) reject("expected_row_object");
  const sellerId = saleIdentifier(row.sellerId, "sellerId", reject);
  if (sellerId !== scope.sellerId) reject("seller_mismatch", "sellerId");
  if (row.affiliate !== "TRENDYOLTR" || (row.country !== undefined && row.country !== "Türkiye") ||
      (row.currency !== undefined && row.currency !== "TRY") || row.storeId != null) reject("market_or_currency_mismatch");
  // Sale is the request selector; the documented Turkish row label is Satış.
  if (row.transactionType !== "Satış") reject("unsupported_transaction_type", "transactionType");
  const transactionDate = saleDate(row.transactionDate, "transactionDate", reject);
  const millis = Number(transactionDate.millis);
  if (millis < Number(scope.fromMillis) || millis >= Number(scope.untilMillis)) reject("transaction_outside_window", "transactionDate");
  const parseMoney = (field: string) => parseSourceMoney("TRY", jsonScalarText(row[field])) ?? reject("invalid_decimal", field);
  const debt = parseMoney("debt");
  if (debt.minor !== 0n) reject("unsupported_debt", "debt");
  const credit = parseMoney("credit");
  if (credit.minor === null) reject("sub_minor_credit", "credit");
  if (credit.minor < 0n) reject("negative_credit", "credit");
  return {
    statementId: saleIdentifier(row.id, "id", reject), sellerId,
    orderNumber: saleIdentifier(row.orderNumber, "orderNumber", reject),
    shipmentPackageId: saleIdentifier(row.shipmentPackageId, "shipmentPackageId", reject),
    paymentOrderId: row.paymentOrderId == null ? null : saleIdentifier(row.paymentOrderId, "paymentOrderId", reject),
    transactionDate, paymentDate: row.paymentDate == null ? null : saleDate(row.paymentDate, "paymentDate", reject),
    debtOriginal: debt.original, creditOriginal: credit.original, creditMinor: credit.minor,
    commissionAmountOriginal: row.commissionAmount == null ? null : parseMoney("commissionAmount").original,
    sellerRevenueOriginal: row.sellerRevenue == null ? null : parseMoney("sellerRevenue").original,
  };
}
