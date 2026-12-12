export const integrationResources = [
  "orders", "products", "inventory", "refunds", "fees", "shipping_costs", "settlements", "payouts",
  "advertising", "product_costs", "taxes", "transactions", "exchange_rates",
] as const;
export type IntegrationResource = typeof integrationResources[number];

export type DecimalString = string;
export type CurrencyCode = string;
export type Money = { amount: DecimalString; currency: CurrencyCode };

/** All IDs are scoped; provider IDs and target IDs are distinct (for example Trendyol TR vs Global). */
export type IntegrationScope = {
  workspaceId: string;
  storeId: string;
  salesChannelId: string;
  targetId: string;
  providerId: string;
  market: string;
  externalAccountId: string;
};

/** Opaque provenance only. Raw provider payloads and credentials never belong in this record. */
export type SourceEvidence = {
  providerId: string;
  entity: string;
  externalId: string;
  sourceVersion: string | null;
  schemaVersion: string | null;
  observedAt: string;
  effectiveAt: string | null;
  contentSha256: string;
  rawPayloadRef: string | null;
};

/** Provider extensions are non-secret, named fields explicitly allowlisted by the adapter. */
export type ProviderExtension = {
  providerId: string;
  fields: Readonly<Record<string, string | boolean | null>>;
};

export type FieldGapReason = "not_reported" | "unsupported" | "permission_missing" | "invalid_source" | "not_applicable";
export type FieldGap = { field: string; reason: FieldGapReason };

export type UniversalRecordKind =
  | "order" | "order_item" | "refund" | "product" | "inventory_level" | "fee" | "shipping_cost"
  | "settlement" | "payout" | "advertising_spend" | "product_cost" | "tax" | "financial_transaction" | "fx_rate";

type RecordBase<K extends UniversalRecordKind> = {
  schemaVersion: 1;
  kind: K;
  externalId: string;
  scope: IntegrationScope;
  evidence: SourceEvidence;
  extensions: readonly ProviderExtension[];
  /** Every nullable canonical field must say why its source value is unavailable. */
  fieldGaps: readonly FieldGap[];
};

export type ExternalOrder = RecordBase<"order"> & {
  orderReference: string | null;
  status: string | null;
  financialStatus: string | null;
  placedAt: string | null;
  currency: CurrencyCode | null;
  subtotal: Money | null;
  discount: Money | null;
  shipping: Money | null;
  tax: Money | null;
  total: Money | null;
};
export type OrderItem = RecordBase<"order_item"> & {
  orderExternalId: string;
  lineExternalId: string;
  sku: string | null;
  productExternalId: string | null;
  quantity: DecimalString;
  unitPrice: Money | null;
  lineSubtotal: Money | null;
  sellerDiscount: Money | null;
  platformDiscount: Money | null;
  tax: Money | null;
  total: Money | null;
};
export type Refund = RecordBase<"refund"> & {
  orderExternalId: string;
  lineExternalId: string | null;
  amount: Money;
  quantity: DecimalString | null;
  status: string | null;
  refundedAt: string | null;
};
export type Product = RecordBase<"product"> & {
  sku: string | null;
  title: string | null;
  status: string | null;
};
export type InventoryLevel = RecordBase<"inventory_level"> & {
  productExternalId: string | null;
  variantExternalId: string | null;
  locationExternalId: string | null;
  availableQuantity: DecimalString | null;
  reservedQuantity: DecimalString | null;
  capturedAt: string;
};
export type Fee = RecordBase<"fee"> & {
  category: string;
  amount: Money;
  orderExternalId: string | null;
  settlementExternalId: string | null;
};
export type ShippingCost = RecordBase<"shipping_cost"> & {
  amount: Money;
  orderExternalId: string | null;
  settlementExternalId: string | null;
  carrier: string | null;
  status: string | null;
};
export type Settlement = RecordBase<"settlement"> & {
  periodStart: string | null;
  periodEnd: string | null;
  status: string | null;
  gross: Money | null;
  fees: Money | null;
  adjustments: Money | null;
  net: Money | null;
};
export type Payout = RecordBase<"payout"> & {
  settlementExternalId: string | null;
  amount: Money;
  status: string | null;
  expectedAt: string | null;
  paidAt: string | null;
  providerPaymentReference: string | null;
};
export type AdvertisingSpend = RecordBase<"advertising_spend"> & {
  campaignExternalId: string | null;
  amount: Money;
  periodStart: string;
  periodEnd: string;
  clicks: DecimalString | null;
  impressions: DecimalString | null;
};
export type ProductCost = RecordBase<"product_cost"> & {
  productExternalId: string | null;
  sku: string | null;
  unitCost: Money;
  validFrom: string;
  validTo: string | null;
  basis: "provider" | "merchant" | "import";
};
export type Tax = RecordBase<"tax"> & {
  relatedExternalId: string;
  taxType: string;
  jurisdiction: string | null;
  amount: Money;
  rate: DecimalString | null;
};
export type FinancialTransaction = RecordBase<"financial_transaction"> & {
  transactionType: string;
  direction: "credit" | "debit";
  amount: Money;
  status: string | null;
  orderExternalId: string | null;
  settlementExternalId: string | null;
};
export type FxRate = RecordBase<"fx_rate"> & {
  baseCurrency: CurrencyCode;
  quoteCurrency: CurrencyCode;
  quotePerBase: DecimalString;
  rateType: "provider" | "reference" | "bank" | "merchant";
  effectiveAt: string;
};

export type UniversalRecord =
  | ExternalOrder | OrderItem | Refund | Product | InventoryLevel | Fee | ShippingCost | Settlement | Payout
  | AdvertisingSpend | ProductCost | Tax | FinancialTransaction | FxRate;

export const recordKindsByResource: Readonly<Record<IntegrationResource, readonly UniversalRecordKind[]>> = {
  orders: ["order", "order_item"],
  products: ["product"],
  inventory: ["inventory_level"],
  refunds: ["refund"],
  fees: ["fee"],
  shipping_costs: ["shipping_cost"],
  settlements: ["settlement"],
  payouts: ["payout"],
  advertising: ["advertising_spend"],
  product_costs: ["product_cost"],
  taxes: ["tax"],
  transactions: ["financial_transaction"],
  exchange_rates: ["fx_rate"],
};

const decimalPattern = /^-?(?:0|[1-9]\d{0,27})(?:\.\d{1,18})?$/;
const digestPattern = /^[a-f0-9]{64}$/;
const extensionFieldPattern = /^[A-Za-z][A-Za-z0-9_.-]{0,79}$/;
const payloadRefPattern = /^(?!.*(?:^|\/)\.{1,2}(?:\/|$))[A-Za-z0-9][A-Za-z0-9._/-]{0,511}$/;
const nonEmptyText = (value: unknown, max = 1024): value is string => typeof value === "string" && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
const nullableText = (value: unknown, max = 1024): value is string | null => value === null || nonEmptyText(value, max);
const isCurrencyCode = (value: unknown): value is CurrencyCode => typeof value === "string" && /^[A-Z]{3}$/.test(value);
const isDecimal = (value: unknown): value is DecimalString => typeof value === "string" && decimalPattern.test(value);
const isPositiveDecimal = (value: unknown): value is DecimalString => isDecimal(value) && /[1-9]/.test(value);

export function isUniversalDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(time.valueOf()) && time.toISOString().slice(0, 10) === value;
}

export function isUniversalInstant(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(Z|[+-](\d{2}):(\d{2}))$/.exec(value);
  if (!match || !isUniversalDate(match[1])) return false;
  const [, , hours, minutes, seconds, zone, offsetHours, offsetMinutes] = match;
  return Number(hours) < 24 && Number(minutes) < 60 && Number(seconds) < 60
    && (zone === "Z" || (Number(offsetHours) <= 23 && Number(offsetMinutes) < 60))
    && Number.isFinite(Date.parse(value));
}

const nullableInstant = (value: unknown): value is string | null => value === null || isUniversalInstant(value);
const nullableDate = (value: unknown): value is string | null => value === null || isUniversalDate(value);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasExactDataKeys(value: unknown, expected: readonly string[]): value is Record<string, unknown> {
  if (!isPlainObject(value)) return false;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== expected.length || keys.some((key) => typeof key !== "string" || !expected.includes(key))) return false;
  return expected.every((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return !!descriptor && descriptor.enumerable === true && "value" in descriptor && descriptor.get === undefined && descriptor.set === undefined;
  });
}

const scopeKeys = ["workspaceId", "storeId", "salesChannelId", "targetId", "providerId", "market", "externalAccountId"] as const;
const evidenceKeys = ["providerId", "entity", "externalId", "sourceVersion", "schemaVersion", "observedAt", "effectiveAt", "contentSha256", "rawPayloadRef"] as const;
const baseRecordKeys = ["schemaVersion", "kind", "externalId", "scope", "evidence", "extensions", "fieldGaps"] as const;
const kindFields: Readonly<Record<UniversalRecordKind, readonly string[]>> = {
  order: ["orderReference", "status", "financialStatus", "placedAt", "currency", "subtotal", "discount", "shipping", "tax", "total"],
  order_item: ["orderExternalId", "lineExternalId", "sku", "productExternalId", "quantity", "unitPrice", "lineSubtotal", "sellerDiscount", "platformDiscount", "tax", "total"],
  refund: ["orderExternalId", "lineExternalId", "amount", "quantity", "status", "refundedAt"],
  product: ["sku", "title", "status"],
  inventory_level: ["productExternalId", "variantExternalId", "locationExternalId", "availableQuantity", "reservedQuantity", "capturedAt"],
  fee: ["category", "amount", "orderExternalId", "settlementExternalId"],
  shipping_cost: ["amount", "orderExternalId", "settlementExternalId", "carrier", "status"],
  settlement: ["periodStart", "periodEnd", "status", "gross", "fees", "adjustments", "net"],
  payout: ["settlementExternalId", "amount", "status", "expectedAt", "paidAt", "providerPaymentReference"],
  advertising_spend: ["campaignExternalId", "amount", "periodStart", "periodEnd", "clicks", "impressions"],
  product_cost: ["productExternalId", "sku", "unitCost", "validFrom", "validTo", "basis"],
  tax: ["relatedExternalId", "taxType", "jurisdiction", "amount", "rate"],
  financial_transaction: ["transactionType", "direction", "amount", "status", "orderExternalId", "settlementExternalId"],
  fx_rate: ["baseCurrency", "quoteCurrency", "quotePerBase", "rateType", "effectiveAt"],
};
const nullableFieldsByKind: Readonly<Record<UniversalRecordKind, readonly string[]>> = {
  order: ["orderReference", "status", "financialStatus", "placedAt", "currency", "subtotal", "discount", "shipping", "tax", "total"],
  order_item: ["sku", "productExternalId", "unitPrice", "lineSubtotal", "sellerDiscount", "platformDiscount", "tax", "total"],
  refund: ["lineExternalId", "quantity", "status", "refundedAt"],
  product: ["sku", "title", "status"],
  inventory_level: ["productExternalId", "variantExternalId", "locationExternalId", "availableQuantity", "reservedQuantity"],
  fee: ["orderExternalId", "settlementExternalId"],
  shipping_cost: ["orderExternalId", "settlementExternalId", "carrier", "status"],
  settlement: ["periodStart", "periodEnd", "status", "gross", "fees", "adjustments", "net"],
  payout: ["settlementExternalId", "status", "expectedAt", "paidAt", "providerPaymentReference"],
  advertising_spend: ["campaignExternalId", "clicks", "impressions"],
  product_cost: ["productExternalId", "sku", "validTo"],
  tax: ["jurisdiction", "rate"],
  financial_transaction: ["status", "orderExternalId", "settlementExternalId"],
  fx_rate: [],
};

function validMoney(value: unknown): value is Money {
  return hasExactDataKeys(value, ["amount", "currency"]) && isDecimal(value.amount) && isCurrencyCode(value.currency);
}

export function isMoney(value: unknown): value is Money {
  try { return validMoney(value); } catch { return false; }
}

function validScope(value: unknown): value is IntegrationScope {
  return hasExactDataKeys(value, scopeKeys) && scopeKeys.every((key) => nonEmptyText(value[key]));
}

export function sameIntegrationScope(a: IntegrationScope, b: IntegrationScope) {
  return a.workspaceId === b.workspaceId && a.storeId === b.storeId && a.salesChannelId === b.salesChannelId
    && a.targetId === b.targetId && a.providerId === b.providerId && a.market === b.market
    && a.externalAccountId === b.externalAccountId;
}

/** Stable natural key; database uniqueness must use the same complete tenant/account scope. */
export function integrationRecordKey(record: Pick<UniversalRecord, "kind" | "externalId" | "scope">) {
  const { workspaceId, storeId, salesChannelId, targetId, providerId, market, externalAccountId } = record.scope;
  return `meridian-integration:v1:${JSON.stringify([workspaceId, storeId, salesChannelId, targetId, providerId, market, externalAccountId, record.kind, record.externalId])}`;
}

export type RecordValidationCode =
  | "invalid_schema_version" | "invalid_record_shape" | "invalid_scope" | "scope_mismatch" | "invalid_external_id"
  | "invalid_source_evidence" | "invalid_money" | "invalid_quantity" | "invalid_timestamp" | "invalid_extension" | "invalid_field_coverage";

function validateRecord(record: unknown, expectedScope: IntegrationScope, allowedExtensionFields: ReadonlySet<string>): RecordValidationCode | null {
  if (!validScope(expectedScope)) return "invalid_scope";
  if (!isPlainObject(record)) return "invalid_record_shape";
  if (record.schemaVersion !== 1) return "invalid_schema_version";
  if (typeof record.kind !== "string" || !Object.hasOwn(kindFields, record.kind)) return "invalid_record_shape";
  const kind = record.kind as UniversalRecordKind;
  if (!hasExactDataKeys(record, [...baseRecordKeys, ...kindFields[kind]])) return "invalid_record_shape";
  if (!validScope(record.scope)) return "invalid_scope";
  if (!sameIntegrationScope(record.scope, expectedScope)) return "scope_mismatch";
  if (!nonEmptyText(record.externalId) || !isPlainObject(record.evidence) || !hasExactDataKeys(record.evidence, evidenceKeys)) return "invalid_external_id";

  const evidence = record.evidence;
  const rawPayloadRefOK = evidence.rawPayloadRef === null
    || (typeof evidence.rawPayloadRef === "string" && payloadRefPattern.test(evidence.rawPayloadRef));
  if (evidence.providerId !== record.scope.providerId || !nonEmptyText(evidence.entity) || !nonEmptyText(evidence.externalId)
    || !(evidence.sourceVersion === null || nonEmptyText(evidence.sourceVersion))
    || !(evidence.schemaVersion === null || nonEmptyText(evidence.schemaVersion))
    || !isUniversalInstant(evidence.observedAt) || !nullableInstant(evidence.effectiveAt)
    || typeof evidence.contentSha256 !== "string" || !digestPattern.test(evidence.contentSha256) || !rawPayloadRefOK) return "invalid_source_evidence";

  if (!Array.isArray(record.extensions) || record.extensions.length > 16) return "invalid_extension";
  for (const extension of record.extensions) {
    if (!hasExactDataKeys(extension, ["providerId", "fields"]) || extension.providerId !== record.scope.providerId || !isPlainObject(extension.fields)) return "invalid_extension";
    const fields = extension.fields;
    const names = Reflect.ownKeys(fields);
    if (names.length > 64 || names.some((name) => typeof name !== "string" || !extensionFieldPattern.test(name) || !allowedExtensionFields.has(name))) return "invalid_extension";
    for (const name of names as string[]) {
      const descriptor = Object.getOwnPropertyDescriptor(fields, name);
      const value = descriptor && "value" in descriptor ? descriptor.value : undefined;
      if (!descriptor?.enumerable || (value !== null && typeof value !== "boolean" && !nonEmptyText(value, 512))) return "invalid_extension";
    }
  }

  if (!Array.isArray(record.fieldGaps) || record.fieldGaps.length > 64) return "invalid_field_coverage";
  const nullableFields = nullableFieldsByKind[kind], gapFields = new Set<string>();
  const gapReasons = ["not_reported", "unsupported", "permission_missing", "invalid_source", "not_applicable"];
  for (const gap of record.fieldGaps) {
    if (!hasExactDataKeys(gap, ["field", "reason"]) || typeof gap.field !== "string"
      || !nullableFields.includes(gap.field) || !gapReasons.includes(String(gap.reason))
      || record[gap.field] !== null || gapFields.has(gap.field)) return "invalid_field_coverage";
    gapFields.add(gap.field);
  }
  if (nullableFields.some((field) => record[field] === null && !gapFields.has(field))) return "invalid_field_coverage";

  const requiredMoney: unknown[] = [], optionalMoney: unknown[] = [], quantities: unknown[] = [];
  const requiredInstants: unknown[] = [], optionalInstants: unknown[] = [], requiredDates: unknown[] = [], optionalDates: unknown[] = [];
  const optionalTexts: unknown[] = [], requiredTexts: unknown[] = [];
  switch (kind) {
    case "order":
      optionalTexts.push(record.orderReference, record.status, record.financialStatus);
      optionalInstants.push(record.placedAt);
      if (record.currency !== null && !isCurrencyCode(record.currency)) return "invalid_money";
      optionalMoney.push(record.subtotal, record.discount, record.shipping, record.tax, record.total);
      break;
    case "order_item":
      requiredTexts.push(record.orderExternalId, record.lineExternalId);
      optionalTexts.push(record.sku, record.productExternalId);
      quantities.push(record.quantity);
      optionalMoney.push(record.unitPrice, record.lineSubtotal, record.sellerDiscount, record.platformDiscount, record.tax, record.total);
      break;
    case "refund":
      requiredTexts.push(record.orderExternalId); optionalTexts.push(record.lineExternalId, record.status);
      requiredMoney.push(record.amount); quantities.push(record.quantity); optionalInstants.push(record.refundedAt);
      break;
    case "product":
      optionalTexts.push(record.sku, record.title, record.status);
      break;
    case "inventory_level":
      optionalTexts.push(record.productExternalId, record.variantExternalId, record.locationExternalId);
      quantities.push(record.availableQuantity, record.reservedQuantity); requiredInstants.push(record.capturedAt);
      break;
    case "fee":
      requiredTexts.push(record.category); optionalTexts.push(record.orderExternalId, record.settlementExternalId); requiredMoney.push(record.amount);
      break;
    case "shipping_cost":
      optionalTexts.push(record.orderExternalId, record.settlementExternalId, record.carrier, record.status); requiredMoney.push(record.amount);
      break;
    case "settlement":
      optionalTexts.push(record.status); optionalMoney.push(record.gross, record.fees, record.adjustments, record.net);
      optionalDates.push(record.periodStart, record.periodEnd);
      if (isUniversalDate(record.periodStart) && isUniversalDate(record.periodEnd) && record.periodStart > record.periodEnd) return "invalid_timestamp";
      break;
    case "payout":
      optionalTexts.push(record.settlementExternalId, record.status, record.providerPaymentReference);
      requiredMoney.push(record.amount); optionalInstants.push(record.expectedAt, record.paidAt);
      break;
    case "advertising_spend":
      optionalTexts.push(record.campaignExternalId); requiredMoney.push(record.amount); quantities.push(record.clicks, record.impressions);
      requiredDates.push(record.periodStart, record.periodEnd);
      if (isUniversalDate(record.periodStart) && isUniversalDate(record.periodEnd) && record.periodStart > record.periodEnd) return "invalid_timestamp";
      break;
    case "product_cost":
      optionalTexts.push(record.productExternalId, record.sku); requiredMoney.push(record.unitCost);
      requiredDates.push(record.validFrom); optionalDates.push(record.validTo);
      if (isUniversalDate(record.validFrom) && isUniversalDate(record.validTo) && record.validFrom > record.validTo) return "invalid_timestamp";
      if (!["provider", "merchant", "import"].includes(String(record.basis))) return "invalid_record_shape";
      break;
    case "tax":
      requiredTexts.push(record.relatedExternalId, record.taxType); optionalTexts.push(record.jurisdiction);
      requiredMoney.push(record.amount); quantities.push(record.rate);
      break;
    case "financial_transaction":
      requiredTexts.push(record.transactionType); optionalTexts.push(record.status, record.orderExternalId, record.settlementExternalId);
      requiredMoney.push(record.amount);
      if (record.direction !== "credit" && record.direction !== "debit") return "invalid_record_shape";
      break;
    case "fx_rate":
      if (!isCurrencyCode(record.baseCurrency) || !isCurrencyCode(record.quoteCurrency)) return "invalid_money";
      if (!isPositiveDecimal(record.quotePerBase)) return "invalid_quantity";
      if (!["provider", "reference", "bank", "merchant"].includes(String(record.rateType))) return "invalid_record_shape";
      requiredInstants.push(record.effectiveAt);
      break;
  }
  if (requiredTexts.some((value) => !nonEmptyText(value)) || optionalTexts.some((value) => !nullableText(value))) return "invalid_record_shape";
  if (requiredMoney.some((value) => !validMoney(value)) || optionalMoney.some((value) => value !== null && !validMoney(value))) return "invalid_money";
  if (quantities.some((value) => value !== null && !isDecimal(value))) return "invalid_quantity";
  if (requiredInstants.some((value) => !isUniversalInstant(value)) || optionalInstants.some((value) => !nullableInstant(value))) return "invalid_timestamp";
  if (requiredDates.some((value) => !isUniversalDate(value)) || optionalDates.some((value) => !nullableDate(value))) return "invalid_timestamp";
  return null;
}

/** Runtime validation is intentionally strict so unknown/raw properties never cross into a durable store. */
export function validateUniversalRecord(
  record: unknown,
  expectedScope: IntegrationScope,
  allowedExtensionFields: readonly string[] = [],
): RecordValidationCode | null {
  try {
    return validateRecord(record, expectedScope, new Set(allowedExtensionFields));
  } catch {
    return "invalid_record_shape";
  }
}
