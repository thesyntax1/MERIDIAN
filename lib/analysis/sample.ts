import { openBook } from "../ledger/book";
import { ledgerHeaders, readLedgerPackage } from "../ledger/input";
import type { LedgerFile, LedgerKind } from "../ledger/model";
import { sampleFiles } from "../ledger/sample";
import { analysisContext, analysisOptions, type AnalysisTool } from "./query";
import { analysisResult } from "./report";
import type { VersionReceipt } from "./versions";

// Separate, explicitly synthetic comparison package. It does not extend the older public or private finance ledger.
const extra: Partial<Record<LedgerKind,string>> = {
  sale: `S-01,2026-11-07,Hepsiburada,HB-01,L1,SKU-H01,French Press,2,600.00,20.00
HB-NEW,2026-11-12,Hepsiburada,HB-02,L1,SKU-H01,French Press,2,760.00,40.00
HB-02,2026-11-16,Hepsiburada,HB-03,L1,SKU-H02,Seramik Demlik,1,240.00,0.00
WEB-01,2026-11-06,Web mağazası,WEB-101,L1,SKU-W01,Keten Sepet,1,450.00,50.00
WEB-02,2026-11-14,Web mağazası,WEB-102,L1,SKU-W02,Masa Düzenleyici,3,1200.00,80.00
WEB-03,2026-11-18,Web mağazası,WEB-103,L1,SKU-W03,Cam Matara,1,300.00,0.00`,
  charge: `HC-01,2026-11-07,Hepsiburada,S-01,cogs,290.00,external
HK-01,2026-11-07,Hepsiburada,S-01,shipping,32.00,platform
HF-01,2026-11-07,Hepsiburada,S-01,commission,58.00,platform
HC-02,2026-11-12,Hepsiburada,HB-NEW,cogs,340.00,external
HK-02,2026-11-12,Hepsiburada,HB-NEW,shipping,35.00,platform
HF-02,2026-11-12,Hepsiburada,HB-NEW,commission,72.00,platform
HC-03,2026-11-16,Hepsiburada,HB-02,cogs,120.00,external
HF-03,2026-11-16,Hepsiburada,HB-02,commission,24.00,platform
WK-01,2026-11-06,Web mağazası,WEB-01,shipping,35.00,external
WC-02,2026-11-14,Web mağazası,WEB-02,cogs,560.00,external
WK-02,2026-11-14,Web mağazası,WEB-02,shipping,80.00,external
WC-03,2026-11-18,Web mağazası,WEB-03,cogs,175.00,external
WK-03,2026-11-18,Web mağazası,WEB-03,shipping,25.00,external`,
  refund: `HR-OLD,2026-11-14,Hepsiburada,S-01,1,120.00,
HR-NEW,2026-11-17,Hepsiburada,HB-NEW,1,240.00,
HR-REV,2026-11-18,Hepsiburada,HB-NEW,1,240.00,HR-NEW
WR-OLD,2026-11-15,Web mağazası,WEB-01,0,80.00,
WR-22,2026-11-18,Web mağazası,WEB-02,1,150.00,`,
};
const file = (kind: LedgerKind, name: string, body: string): LedgerFile => ({ kind, name, csv: `${ledgerHeaders[kind].join(",")}\n${body}\n` });
export const analysisSamplePacks = [
  sampleFiles.map((f) => ({ ...f, name: `ornek-radar-${f.name}`, csv: `${f.csv}${extra[f.kind] ? `${extra[f.kind]}\n` : ""}` })),
  [file("charge", "gec-kayit-giderler.csv", `LATE-TY-OP,2026-11-06,Trendyol,S-01,operating,2.00,external
LATE-TY-COST,2026-11-11,Trendyol,S-05,cogs,0.00,external
LATE-WEB-COST,2026-11-06,Web mağazası,WEB-01,cogs,200.00,external
WEB-AD-2,2026-11-16,Web mağazası,,advertising,25.00,external
WEB-AFTER-2,2026-11-19,Web mağazası,WEB-03,operating,11.00,external`),
  file("refund", "gec-kayit-iadeler.csv", "TY-LATE-R,2026-11-18,Trendyol,S-06,0,30.00,"),
  file("transfer", "gec-kayit-banka.csv", "TY-FINAL-T,2026-11-18,Trendyol,TY-1117-C,150.00")],
] as const;
const rows = analysisSamplePacks.flatMap((files, index) => readLedgerPackage(files).rows.map((row) => ({ ...row, version: index + 1 })));
const books = [openBook([]), openBook(rows.filter((r) => r.version === 1)), openBook(rows)];
const receipt = (version: number): VersionReceipt | null => {
  if (!version) return null;
  const files = analysisSamplePacks[version - 1].map(({ kind, name }) => ({ kind, name, count: rows.filter((r) => r.version === version && r.origin.file === name).length }));
  return { version, createdAt: version === 1 ? "2026-11-18T12:00:00.000Z" : "2026-11-19T09:00:00.000Z", count: files.reduce((n, f) => n + f.count, 0), files };
};

export function readAnalysisSample(tool: AnalysisTool, params: URLSearchParams) {
  const opts = analysisOptions(tool, params);
  const head = 2, version = opts.scope?.version ?? head;
  const book = books[version];
  const context = analysisContext(opts, head, book?.rows[0]?.event.date ?? "2026-11-06", book?.rows.at(-1)?.event.date ?? "2026-11-18", "2026-11-18");
  return analysisResult(book, context, opts, { demo: true }, { before: receipt(context.base), after: receipt(context.scope.version) });
}
