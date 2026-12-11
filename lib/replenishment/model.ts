import type { PurchaseFeedBasis } from "../purchases/model";

export const stockRules = "STOCK-PLAN-1";
export const historyDays = 98;
export const maxForecastDays = 42;
export const maxPlanSkus = 300;
export const maxDemandBytes = 2_300_000;
export const maxDemandRows = maxPlanSkus * historyDays;
export const maxPlanPackageBytes = 3_000_000;
export const maxPlanBodyBytes = 4_500_000;
export const reviewChoices = [7, 14, 21, 28] as const;
export const percentileChoices = [80, 90, 95] as const;
export const planKinds = ["demand", "incoming", "policy"] as const;
export type PlanKind = (typeof planKinds)[number];
export type PlanFile = { kind: PlanKind; name: string; csv: string };
export type Settings = { budget: number; reviewDays: (typeof reviewChoices)[number]; percentile: (typeof percentileChoices)[number] };
export type Stock = { sku: string; product: string; onHand: number; unitCost: number; lead: number };
export type Demand = { date: string; sku: string; units: number; observed: boolean };
export type Incoming = { orderId: string; lineId: string; sku: string; eta: string; units: number };
export type OrderPolicy = { sku: string; pack: number; minimum: number };
export type PlanInputs = { demand: Demand[]; incoming: Incoming[]; policy: OrderPolicy[] };
export type PlanSource = { revision: string; file: string; date: string; skuCount: number };
export type FileBasis = { name: string; kind: PlanKind; sha256: string; count: number; feed?: PurchaseFeedBasis };
export type PlanState = "early_risk" | "reorder" | "covered" | "excess" | "no_demand" | "incomplete" | "long_horizon";
export type ForecastModel = "mean" | "weekday";
export type ForecastDay = { date: string; expected: number; buffered: number; available: number; short: number };
export type Estimate = {
  model: ForecastModel; tuneMae: number; baselineMae: number; validationWindows: number;
  horizonMae: number; dailyRate: number; bufferedDemand: number; intermittent: boolean;
  days: ForecastDay[];
};
export type PlanRow = Stock & {
  state: PlanState; policy: OrderPolicy; arrival: string; horizon: number;
  observedDays: number; missingDays: number; censoredDays: number;
  coveragePattern: string; coverageGaps: { date: string; kind: "missing" | "censored" }[]; orders: Incoming[];
  incomingWithin: number; overdue: number; incomingLater: number;
  dataAvailable: boolean; estimate: Estimate | null;
  firstShort: string | null; earlyShort: number | null; afterArrivalNeed: number | null; suggested: number | null;
  quote: number | null; funded: number | null; spend: number; unfilled: number | null;
};
export type StockPlan = {
  rules: typeof stockRules; asOf: string; historyFrom: string; settings: Settings; ignoredDemandRows: number;
  rows: PlanRow[]; totals: {
    affected: number; unforecastable: number; needsOrder: number; earlyRisk: number; unpriced: number; overdueSkus: number;
    fundedCount: number; spend: number; remaining: number;
  };
};
export type PlanPreview = { source: PlanSource; report: StockPlan; files: FileBasis[]; digest: string; dataDigest: string };
export type PlanReceipt = { id: string; source: PlanSource; settings: Settings; spend: number; createdAt: string; digest: string };
export type SavedPlan = PlanPreview & { receipt: PlanReceipt };
export type PlanningView = { stock: PlanSource | null; history: PlanReceipt[]; selected: SavedPlan | null; selectedFeedCurrent: boolean | null };
export class PlanError extends Error { constructor(message: string) { super(message); this.name = "PlanError"; } }
