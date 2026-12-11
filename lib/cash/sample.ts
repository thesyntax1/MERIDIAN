import { openBook } from "../ledger/book";
import { readLedgerPackage } from "../ledger/input";
import { sampleFiles } from "../ledger/sample";
import { parsePlanFiles } from "../replenishment/input";
import { buildStockPlan } from "../replenishment/plan";
import { samplePlanFiles, sampleSettings, sampleStock, sampleStockDate } from "../replenishment/sample";
import { buildCashCalendar } from "./calendar";
import { readSchedule, scheduleHeader, scheduleName } from "./input";
import type { CashSettings, ScheduleFile } from "./model";

export const cashSampleSettings: CashSettings = { asOf: "2026-11-18", opening: 1_100_000, floor: 200_000, horizon: 30, delay: 7, rate: 75 };
export const cashSampleDue = "2026-11-23";
export const cashSampleFile: ScheduleFile = { name: scheduleName, csv: [
  scheduleHeader.join(","),
  "AR-01,2026-11-21,receipt,2000.00,committed,,,Onaylı B2B ödeme planı",
  "BILL-01,2026-11-22,payment,3500.00,committed,,,Açık lojistik faturası",
  "AR-02,2026-11-22,receipt,4000.00,expected,,,Bayiden beklenen tahsilat",
  "BANK-01,2026-11-23,payout,150.00,expected,Trendyol,TY-1117-C,Tarihi girilen hakediş",
  "BANK-02,2026-11-23,payout,4.00,expected,Trendyol,TY-1114-A,Açık kısmi tutar",
  "BANK-03,2026-11-25,payout,10.00,expected,Trendyol,TY-1118-D,Ekstre bekleyen hakediş",
  "BILL-02,2026-12-02,payment,1250.00,committed,,,Paket malzemesi vadesi",
].join("\n") + "\n" };

const book = openBook(readLedgerPackage(sampleFiles).rows.map((r) => ({ ...r, version: 1 })));
const schedule = readSchedule(cashSampleFile).lines;
const stock = buildStockPlan(sampleStock, sampleStockDate, parsePlanFiles(samplePlanFiles, new Set(sampleStock.map(({ sku }) => sku)), sampleStockDate).inputs, sampleSettings);

export function sampleCalendar(settings: CashSettings = cashSampleSettings, includeBasket = true) {
  const due = cashSampleDue;
  return buildCashCalendar({ book, version: 1, settings, schedule, purchase: includeBasket ? { id: "sample", revision: "sample", stockDate: stock.asOf, due, cost: stock.totals.spend, skuCount: stock.totals.fundedCount } : null });
}
