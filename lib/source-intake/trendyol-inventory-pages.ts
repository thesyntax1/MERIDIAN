import { jsonObject, jsonScalarText } from "../ledger/trendyol-json";
import {
  InventoryError, inventorySha256, readBoundInventoryPage, readInventoryDocument, stopInventory as stop,
  trendyolInventoryFiles, trendyolInventoryLimits,
  type InventoryFailedStatus, type InventoryIssue, type InventoryPageSlot,
} from "./trendyol-inventory-packet";
import { readInventoryProductControls, readInventoryProductSelection, reconcileInventoryProductSet } from "./trendyol-inventory-product-set";

export const trendyolInventoryPagesRules = "MERIDIAN-TRENDYOL-INVENTORY-PAGES-1";
export const trendyolInventoryPagesFiles = { capture: trendyolInventoryFiles.capture,
  page0: "inventory.v2.page-0.json", page1: "inventory.v2.page-1.json", control: trendyolInventoryFiles.control } as const;
export const trendyolInventoryPagesLimits = { capture: trendyolInventoryLimits.capture,
  page0: trendyolInventoryLimits.page, page1: trendyolInventoryLimits.page, control: trendyolInventoryLimits.control } as const;
export type InventoryPagesDocument = keyof typeof trendyolInventoryPagesFiles;
export type InventoryPagesDocuments = Record<"capture" | "control", string> & Partial<Record<InventoryPageSlot, string>>;

const base = { rules: trendyolInventoryPagesRules, authorizesIntake: false, catalogCompletenessProven: false,
  physicalStockProven: false, stockFreshnessProven: false } as const;
const pageSlots = ["page0", "page1"] as const;
const pageIndex = (slot: InventoryPageSlot): 0 | 1 => slot === "page0" ? 0 : 1;

export function rejectedTrendyolInventoryPages(status: InventoryFailedStatus, issue: InventoryIssue) {
  return { ...base, status, read: null, issue };
}

function bindings(raw: unknown) {
  const at = { document: "capture" } as const;
  if (!Array.isArray(raw) || raw.length !== 2) stop(at, "invalid_page_manifest", "pages");
  return raw.map((entry, page) => {
    const row = jsonObject(entry);
    if (!row || jsonScalarText(row.page) !== String(page) || typeof row.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(row.sha256)) {
      stop(at, "invalid_page_manifest", `pages[${page}]`);
    }
    return row.sha256;
  });
}

function readPages(documents: InventoryPagesDocuments, digests: readonly string[]) {
  const pages = pageSlots.map((document) => {
    const raw = documents[document];
    if (raw === undefined) stop({ document }, "missing_page");
    const page = pageIndex(document);
    return { document, page, raw, body: readBoundInventoryPage(raw, digests[page], document) };
  });
  const observed = pages.map(({ body }) => jsonScalarText(body.page));
  if ((observed[0] === "0" || observed[0] === "1") && observed[0] === observed[1]) {
    stop({ document: "page1" }, "duplicate_page", "page", { document: "page0" });
  }
  return pages.map(({ document, page, raw, body }) => {
    const at = { document };
    if (jsonScalarText(body.page) !== String(page)) stop(at, "wrong_page_number", "page");
    if (jsonScalarText(body.size) !== "1") stop(at, "page_size_mismatch", "size");
    for (const field of ["totalPages", "totalElements"] as const) {
      if (jsonScalarText(body[field]) !== "2") stop(at, "unsupported_page_totals", field);
    }
    if (!Array.isArray(body.content) || body.content.length !== 1) stop(at, "page_length_mismatch", "content");
    return { document, page, raw, entry: body.content[0] as unknown };
  });
}

/** Internal T15 evidence for identity comparisons. Throws InventoryError; do not serialize product identities. */
export function verifyTrendyolInventoryPages(documents: InventoryPagesDocuments) {
  const capture = readInventoryDocument(documents.capture, "capture");
  const selection = readInventoryProductSelection(capture, trendyolInventoryPagesRules);
  const digests = bindings(capture.pages);
  const controls = readInventoryProductControls(documents.control, selection, trendyolInventoryPagesRules);
  const pages = readPages(documents, digests);
  const entries = pages.map(({ document, entry }) => ({ entry, at: { document, contentIndex: 0 } }));
  const products = reconcileInventoryProductSet(entries, selection, controls).map(({ product, at, stock, controlRow }) => ({
    product,
    observation: { ...stock, sourceRow: { document: trendyolInventoryPagesFiles[at.document], page: pageIndex(at.document),
      contentIndex: at.contentIndex, variantIndex: at.variantIndex }, controlRow },
  }));
  return { scope: selection.scope, products,
    pages: pages.map(({ document, page }) => ({ document: trendyolInventoryPagesFiles[document], page, productCount: 1 })),
    evidenceSha256: inventorySha256(JSON.stringify([trendyolInventoryPagesRules, documents.capture, pages[0].raw, pages[1].raw, documents.control])),
  };
}

/** Verify a declared local capture and emit redacted observations for the two bound pages. */
export function checkTrendyolInventoryPages(documents: InventoryPagesDocuments) {
  try {
    const { scope, products, pages, evidenceSha256 } = verifyTrendyolInventoryPages(documents);
    return { ...base, status: "synthetic_pass" as const, read: { capturedAt: scope.capturedAt, sharesSourceStockCode: true as const,
      pages, products: products.map(({ observation }) => observation) }, evidenceSha256 };
  } catch (error) {
    if (!(error instanceof InventoryError)) throw error;
    return rejectedTrendyolInventoryPages(error.status, error.issue);
  }
}
