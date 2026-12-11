import { isLedgerDate } from "../ledger/model";
import { isTrendyolId, jsonObject, jsonScalarText, readTrendyolJson, TrendyolJsonError } from "../ledger/trendyol-json";

export const trendyolClaimRules = "MERIDIAN-TRENDYOL-CLAIM-1";
export const trendyolClaimFiles = { capture: "capture.json", page: "claims.json", control: "control.json" } as const;
export const trendyolClaimLimits = { capture: 4_096, page: 192_000, control: 32_000, items: 128, priorOrderedUnits: 10_000 } as const;
export type ClaimDocument = keyof typeof trendyolClaimFiles;
export type ClaimDocuments = Record<ClaimDocument, string>;
type Location = { document: ClaimDocument; contentIndex?: number; orderLineIndex?: number; claimItemIndex?: number };
type Issue = Location & { code: string; field?: string };
type FailedStatus = "blocked" | "invalid_package";
type JsonObject = Record<string, unknown>;
type Scope = { sellerId: string; claimId: string; orderNumber: string };
type ItemStatus = "Created" | "Accepted";
type References = { claimItemId: string; orderLineItemId: string; status: ItemStatus };
type ClaimUnit = References & {
  origin: { document: typeof trendyolClaimFiles.page; contentIndex: 0; orderLineIndex: 0; claimItemIndex: number };
};

const base = { rules: trendyolClaimRules, authorizesIntake: false, refundPaymentProven: false } as const;
const encoder = new TextEncoder();
const localDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" });

export function rejectedTrendyolClaim(status: FailedStatus, issue: Issue) {
  return { ...base, status, counts: null, issue };
}

class ClaimError extends Error {
  constructor(readonly issue: Issue, readonly status: FailedStatus = "blocked") { super(issue.code); }
}

function stop(at: Location, code: string, field?: string): never {
  throw new ClaimError({ ...at, code, field });
}

function readDocument(raw: string, document: ClaimDocument): JsonObject {
  if (encoder.encode(raw).byteLength > trendyolClaimLimits[document]) throw new ClaimError({ code: "file_too_large", document }, "invalid_package");
  let value: unknown;
  try { value = readTrendyolJson(raw); }
  catch (error) {
    if (!(error instanceof TrendyolJsonError)) throw error;
    throw new ClaimError({ code: error.code, document }, "invalid_package");
  }
  const object = jsonObject(value);
  if (!object) throw new ClaimError({ code: "expected_object", document }, "invalid_package");
  return object;
}

function int64(object: JsonObject, field: string, at: Location): string {
  const text = jsonScalarText(object[field]);
  if (!isTrendyolId(text)) stop(at, "invalid_int64", field);
  return text;
}

function uuid(object: JsonObject, field: string, at: Location): string {
  const text = object[field];
  if (typeof text !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(text)) stop(at, "invalid_claim_identifier", field);
  return text;
}

function boundedCount(object: JsonObject, field: string, at: Location, limit: number): number {
  const text = jsonScalarText(object[field]);
  if (!/^[1-9]\d{0,4}$/.test(text) || Number(text) > limit) stop(at, "invalid_count", field);
  return Number(text);
}

function date(object: JsonObject, field: string, at: Location) {
  const millis = jsonScalarText(object[field]);
  if (!/^[1-9]\d{11,12}$/.test(millis)) stop(at, "invalid_millis", field);
  const istanbulDay = localDay.format(new Date(Number(millis)));
  if (!isLedgerDate(istanbulDay)) stop(at, "invalid_millis", field);
  return { millis, istanbulDay };
}

function status(value: unknown, at: Location, field: string): ItemStatus {
  if (value !== "Created" && value !== "Accepted") stop(at, "unsupported_claim_status", field);
  return value;
}

function scope(document: "capture" | "control", object: JsonObject): Scope {
  const at = { document };
  if (object.rules !== trendyolClaimRules || object.synthetic !== true || object.service !== "getClaims" || object.market !== "TR") {
    stop(at, "unsupported_scope");
  }
  // The documented response does not supply a seller ID. This is local context, not provider authentication.
  return { sellerId: int64(object, "sellerId", at), orderNumber: int64(object, "orderNumber", at), claimId: uuid(object, "claimId", at) };
}

function readControl(object: JsonObject, capture: Scope) {
  const declared = scope("control", object);
  const at = { document: "control" } as const;
  for (const field of ["sellerId", "orderNumber", "claimId"] as const) {
    if (capture[field] !== declared[field]) stop(at, "control_scope_mismatch", field);
  }
  const requestedUnits = boundedCount(object, "expectedRequestedUnits", at, trendyolClaimLimits.items);
  const priorOrderedUnits = boundedCount(object, "priorOrderedUnits", at, trendyolClaimLimits.priorOrderedUnits);
  if (requestedUnits >= priorOrderedUnits) stop(at, "not_a_partial_claim", "priorOrderedUnits");
  if (!Array.isArray(object.expectedItems) || object.expectedItems.length !== requestedUnits) stop(at, "invalid_control_items", "expectedItems");
  const byId = new Map<string, References>();
  const seenUnits = new Set<string>();
  for (const [claimItemIndex, value] of object.expectedItems.entries()) {
    const position = { ...at, claimItemIndex };
    const item = jsonObject(value);
    if (!item) stop(position, "expected_control_item");
    const claimItemId = uuid(item, "claimItemId", position);
    const orderLineItemId = int64(item, "orderLineItemId", position);
    if (byId.has(claimItemId)) stop(position, "duplicate_control_claim_item", "claimItemId");
    if (seenUnits.has(orderLineItemId)) stop(position, "duplicate_control_order_unit", "orderLineItemId");
    byId.set(claimItemId, { claimItemId, orderLineItemId, status: status(item.status, position, "status") });
    seenUnits.add(orderLineItemId);
  }
  return { requestedUnits, priorOrderedUnits, byId, orderShipmentPackageId: int64(object, "orderShipmentPackageId", at),
    orderOutboundPackageId: int64(object, "orderOutboundPackageId", at), orderLineId: int64(object, "orderLineId", at),
    claimDate: date(object, "claimDate", at) };
}

function readPage(page: JsonObject, capture: Scope, control: ReturnType<typeof readControl>) {
  const atPage = { document: "page" } as const;
  boundedCount(page, "size", atPage, 200);
  if (jsonScalarText(page.page) !== "0" || jsonScalarText(page.totalPages) !== "1" || jsonScalarText(page.totalElements) !== "1" ||
      !Array.isArray(page.content) || page.content.length !== 1) stop(atPage, "incomplete_or_unsupported_page");
  const at = { ...atPage, contentIndex: 0 } as const;
  const claim = jsonObject(page.content[0]);
  if (!claim) stop(at, "expected_claim_object");
  const claimId = uuid(claim, "claimId", at);
  if (claimId !== capture.claimId) stop(at, "claim_id_mismatch", "claimId");
  if (claim.id !== undefined && uuid(claim, "id", at) !== claimId) stop(at, "ambiguous_claim_id", "id");
  const orderNumber = int64(claim, "orderNumber", at);
  if (orderNumber !== capture.orderNumber) stop(at, "order_mismatch", "orderNumber");
  if (jsonScalarText(claim.channelId) !== "1") stop(at, "unsupported_claim_channel", "channelId");
  // These package references serve different roles. Never substitute the return package for outbound.
  const orderShipmentPackageId = int64(claim, "orderShipmentPackageId", at);
  const orderOutboundPackageId = int64(claim, "orderOutboundPackageId", at);
  if (orderShipmentPackageId !== control.orderShipmentPackageId) stop(at, "return_package_mismatch", "orderShipmentPackageId");
  if (orderOutboundPackageId !== control.orderOutboundPackageId) stop(at, "outbound_package_mismatch", "orderOutboundPackageId");
  const claimDate = date(claim, "claimDate", at);
  const lastModifiedDate = date(claim, "lastModifiedDate", at);
  if (claimDate.millis !== control.claimDate.millis) stop(at, "claim_date_mismatch", "claimDate");
  if (Number(lastModifiedDate.millis) < Number(claimDate.millis)) stop(at, "invalid_claim_chronology", "lastModifiedDate");
  if (claim.replacementOutboundpackageinfo != null || claim.rejectedPackageInfo != null || claim.rejectedpackageinfo != null) {
    stop(at, "unsupported_followup_package");
  }
  if (!Array.isArray(claim.items) || claim.items.length !== 1) stop(at, "missing_or_multiple_order_line_groups", "items");
  const atLine = { ...at, orderLineIndex: 0 } as const;
  const group = jsonObject(claim.items[0]);
  const orderLine = group && jsonObject(group.orderLine);
  if (!group || !orderLine) stop(atLine, "expected_order_line_group", "orderLine");
  const orderLineId = int64(orderLine, "id", atLine);
  if (orderLineId !== control.orderLineId) stop(atLine, "order_line_reference_mismatch", "id");
  if (!Array.isArray(group.claimItems) || group.claimItems.length !== control.requestedUnits) stop(atLine, "claim_unit_count_mismatch", "claimItems");
  const seenClaims = new Set<string>();
  const seenUnits = new Set<string>();
  const items = group.claimItems.map((value, claimItemIndex): ClaimUnit => {
    const position = { ...atLine, claimItemIndex };
    const item = jsonObject(value);
    if (!item) stop(position, "expected_claim_item");
    const claimItemId = uuid(item, "id", position);
    const orderLineItemId = int64(item, "orderLineItemId", position);
    if (seenClaims.has(claimItemId)) stop(position, "duplicate_claim_item", "id");
    if (seenUnits.has(orderLineItemId)) stop(position, "duplicate_order_unit", "orderLineItemId");
    seenClaims.add(claimItemId);
    seenUnits.add(orderLineItemId);
    const itemStatus = status(jsonObject(item.claimItemStatus)?.name, position, "claimItemStatus.name");
    const expected = control.byId.get(claimItemId);
    if (!expected) stop(position, "uncontrolled_claim_item", "id");
    if (orderLineItemId !== expected.orderLineItemId) stop(position, "order_unit_reference_mismatch", "orderLineItemId");
    if (itemStatus !== expected.status) stop(position, "claim_status_mismatch", "claimItemStatus.name");
    return { claimItemId, orderLineItemId, status: itemStatus,
      origin: { document: trendyolClaimFiles.page, contentIndex: 0, orderLineIndex: 0, claimItemIndex } };
  });
  return { claim: { claimId, orderNumber, orderShipmentPackageId, orderOutboundPackageId, orderLineId, claimDate, lastModifiedDate }, items };
}

/** One selected synthetic claim group only. Status and unit counts are not financial facts. */
export function checkTrendyolClaim(documents: ClaimDocuments) {
  try {
    const capture = scope("capture", readDocument(documents.capture, "capture"));
    const control = readControl(readDocument(documents.control, "control"), capture);
    const evidence = readPage(readDocument(documents.page, "page"), capture, control);
    const unitsByStatus: Record<ItemStatus, number> = { Created: 0, Accepted: 0 };
    for (const item of evidence.items) unitsByStatus[item.status]++;
    return { ...base, status: "synthetic_pass" as const, counts: { claimCount: 1, orderLineGroupCount: 1,
      requestedUnits: evidence.items.length, priorOrderedUnits: control.priorOrderedUnits, unitsByStatus }, ...evidence };
  } catch (error) {
    if (!(error instanceof ClaimError)) throw error;
    return rejectedTrendyolClaim(error.status, error.issue);
  }
}
