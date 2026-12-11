export const packetRules = "INCELEME-PAKETI-TRY-1";
export const packetTables = {
  "dosyalar.csv": ["file_no", "file_id", "title", "channel", "from", "to", "revision", "base_version", "target_version", "review_state", "basis_state", "followup_on",
    "imported", "context", "shared", "result_before_try", "result_after_try", "bank_before_try", "bank_after_try", "missing_cost_before", "missing_cost_after",
    "base_digest", "target_digest", "archive_path", "difference_path"],
  "yedi-kontrol.csv": ["file_no", "check_key", "label", "changed", "before_state", "after_state", "before_count", "after_count", "before_try", "after_try"],
  "dayanak-indeksi.csv": ["record_no", "kind", "event_id", "channel", "event_on", "source_version", "source_file", "source_record", "file_count", "mixed"],
  "iliskiler.csv": ["record_no", "file_no", "change", "reason", "difference_page"],
} as const;
export const packetMembers = ["OKU.md", "dosyalar.csv", "yedi-kontrol.csv", "dayanak-indeksi.csv", "iliskiler.csv"] as const;
export type PacketMember = typeof packetMembers[number];
export type PacketTable = keyof typeof packetTables;
