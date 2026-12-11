import { ledgerHeaders, ledgerNames } from "./input";
import type { LedgerFile, LedgerKind } from "./model";

const file = (kind: LedgerKind, data: string): LedgerFile => ({ kind, name: ledgerNames[kind], csv: `${ledgerHeaders[kind].join(",")}\n${data.trim()}\n` });

// All identifiers and business figures are synthetic, not a marketplace or bank response.
export const sampleFiles: LedgerFile[] = [
  file("sale", `
S-01,2026-11-06,Trendyol,TY-61001,01,SKU-T01,Kamp Termosu,3,900.00,40.00
S-02,2026-11-06,Trendyol,TY-61001,02,SKU-T02,Günlük Sırt Çantası,1,500.00,0.00
S-03,2026-11-07,Trendyol,TY-61003,01,SKU-T01,Kamp Termosu,1,250.00,0.00
S-04,2026-11-10,Trendyol,TY-61004,01,SKU-T03,Atölye Lambası,1,200.00,0.00
S-05,2026-11-11,Trendyol,TY-61005,01,SKU-T04,Kanvas Çanta,1,120.00,0.00
S-06,2026-11-17,Trendyol,TY-61006,01,SKU-T04,Kanvas Çanta,1,75.00,0.00
S-07,2026-11-18,Trendyol,TY-61007,01,SKU-T05,Kahve Filtresi,1,20.00,0.00`),
  file("refund", `
R-01,2026-11-09,Trendyol,S-01,1,140.25,
R-02,2026-11-13,Trendyol,S-01,0,55.75,
R-03,2026-11-15,Trendyol,S-01,0,30.10,R-01`),
  file("charge", `
C-01,2026-11-06,Trendyol,S-01,cogs,330.00,external
C-02,2026-11-06,Trendyol,S-02,cogs,220.00,external
C-03,2026-11-07,Trendyol,S-03,cogs,105.00,external
C-04,2026-11-09,Trendyol,S-01,cogs,-110.00,external
C-05,2026-11-10,Trendyol,S-04,cogs,160.00,external
C-06,2026-11-17,Trendyol,S-06,cogs,0.00,external
C-07,2026-11-18,Trendyol,S-07,cogs,10.00,external
F-01,2026-11-06,Trendyol,S-01,commission,96.60,platform
F-02,2026-11-10,Trendyol,S-04,commission,30.00,platform
F-03,2026-11-17,Trendyol,S-06,commission,5.75,platform
F-04,2026-11-18,Trendyol,S-07,commission,20.00,platform
K-01,2026-11-07,Trendyol,S-01,shipping,49.90,platform
AD-01,2026-11-09,Trendyol,,advertising,32.10,external
TAX-01,2026-11-07,Trendyol,S-02,tax,8.75,external
OP-01,2026-11-13,Trendyol,,operating,2.00,external
RES-01,2026-11-15,Trendyol,,reserve,14.35,platform
WH-01,2026-11-16,Trendyol,S-04,withholding,20.00,platform`),
  file("allocation", `
A-01,2026-11-14,Trendyol,TY-1114-A,sale,S-01,600.00,
A-02,2026-11-14,Trendyol,TY-1114-A,sale,S-02,500.00,
A-03,2026-11-14,Trendyol,TY-1114-A,refund,R-01,-140.25,
A-04,2026-11-14,Trendyol,TY-1114-A,charge,F-01,-96.60,
A-05,2026-11-14,Trendyol,TY-1114-A,charge,K-01,-49.90,
A-06,2026-11-16,Trendyol,TY-1116-B,sale,S-01,260.00,
A-07,2026-11-15,Trendyol,TY-1116-B,sale,S-03,250.00,
A-08,2026-11-16,Trendyol,TY-1116-B,sale,S-03,-10.00,A-07
A-09,2026-11-16,Trendyol,TY-1116-B,refund,R-02,-55.75,
A-10,2026-11-16,Trendyol,TY-1116-B,refund,R-03,30.10,
A-11,2026-11-16,Trendyol,TY-1116-B,charge,RES-01,-14.35,
A-12,2026-11-17,Trendyol,TY-1117-C,sale,S-04,200.00,
A-13,2026-11-17,Trendyol,TY-1117-C,charge,F-02,-30.00,
A-14,2026-11-17,Trendyol,TY-1117-C,charge,WH-01,-20.00,
A-15,2026-11-18,Trendyol,TY-1118-D,sale,S-05,120.00,
A-16,2026-11-18,Trendyol,TY-1118-Z,sale,S-07,20.00,
A-17,2026-11-18,Trendyol,TY-1118-Z,charge,F-04,-20.00,`),
  file("statement", `
ST-01,2026-11-14,Trendyol,TY-1114-A,sale,S-01,600.00
ST-02,2026-11-14,Trendyol,TY-1114-A,sale,S-02,500.00
ST-03,2026-11-14,Trendyol,TY-1114-A,refund,R-01,-152.25
ST-04,2026-11-14,Trendyol,TY-1114-A,charge,F-01,-96.61
ST-05,2026-11-14,Trendyol,TY-1114-A,charge,K-01,-49.90
ST-06,2026-11-14,Trendyol,TY-1114-A,,,-4.89
ST-07,2026-11-16,Trendyol,TY-1116-B,sale,S-01,258.00
ST-08,2026-11-16,Trendyol,TY-1116-B,sale,S-03,242.00
ST-09,2026-11-16,Trendyol,TY-1116-B,refund,R-02,-55.75
ST-10,2026-11-16,Trendyol,TY-1116-B,refund,R-03,30.10
ST-11,2026-11-16,Trendyol,TY-1116-B,charge,RES-01,-14.35
ST-12,2026-11-17,Trendyol,TY-1117-C,sale,S-04,200.00
ST-13,2026-11-17,Trendyol,TY-1117-C,charge,F-02,-30.00
ST-14,2026-11-17,Trendyol,TY-1117-C,charge,WH-01,-20.00
ST-15,2026-11-18,Trendyol,TY-1118-Z,sale,S-07,20.00
ST-16,2026-11-18,Trendyol,TY-1118-Z,charge,F-04,-20.00`),
  file("transfer", `
BK-01,2026-11-15,Trendyol,TY-1114-A,500.00
BK-02,2026-11-16,Trendyol,TY-1114-A,292.35
BK-03,2026-11-17,Trendyol,TY-1116-B,460.00
BK-04,2026-11-18,Trendyol,TY-1118-Z,0.00`),
];
