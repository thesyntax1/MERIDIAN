import type { LedgerError } from "./ledger/model";

const ledgerMessages: Record<string, string> = {
  package: "Select between one and six CSV files.", kind: "Add at most one file for each record type.",
  file: "Could not read this CSV. Use a .csv file encoded as UTF-8 with comma-separated fields and valid quotes.",
  header: "The header must match the downloaded template, in the same field order.",
  empty: "Add at least one data record below the template header.", size: "Files must be at most 580 KB each and 1.4 MB combined.",
  limit: "Record limit reached (4,000 per file, 8,000 per package, 30,000 per workspace).",
  row: "A field does not match the template. Check the column count, date, IDs, units and TRY amounts in this record.",
  conflict: "This event ID already exists with different values. Existing records are not overwritten.",
  duplicate: "This event ID appears more than once with the same channel and type.", line: "That order line already has a sales event in this channel.",
  "sale-anchor": "Reference an existing sale_id in the same channel. A cost or refund cannot predate its sale.",
  "refund-reversal": "Reference the original refund in the same channel. Reversals cannot exceed the original.",
  "refund-balance": "Cumulative refunds cannot exceed the sale quantity or value after discount.",
  "cogs-balance": "A product-cost reversal cannot exceed the recorded cost for the sale.",
  "allocation-anchor": "Link the allocation to an eligible sale, refund or platform charge at or before this date in the same channel.",
  "allocation-cash": "This source does not have a platform cash amount to allocate.",
  "allocation-sign": "The allocation and its source must have the same sign.",
  "allocation-reversal": "Reverse a prior allocation for the same payout and source, with the opposite sign.",
  "allocation-balance": "Cumulative allocations cannot exceed the cash amount available for this source.",
  future: "This record is dated in the future. Imports contain recorded activity, not forecasts.",
};
export const describeLedgerIssue = (error: LedgerError) => ({
  error: error.code === "row" && error.location?.field
    ? "Use a plain TRY amount with up to two decimal places, a decimal point if needed, and the sign allowed by the template. No currency symbols or thousands separators."
    : ledgerMessages[error.code] ?? "The ledger could not validate this record.",
  code: error.code, location: error.location,
});
