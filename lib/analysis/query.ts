import { addDays, channels, type Channel, type ChannelFilter } from "../commerce";
import { earlierPeriod, firstLedgerDay, periodDays, type DecisionBoundary } from "../decision/location";
import type { LedgerScope } from "../ledger/contracts";
import { identifierPattern, isLedgerDate, ledgerKinds, maxLedgerEvents, type LedgerKind, type LedgerRange } from "../ledger/model";
import { OrderReadError } from "../ledger/orders";

export const analysisRules = "ANALYSIS-TRY-1";
export const analysisPaths = { channels: "/kanal-radari", returns: "/iade-mercegi", versions: "/defter-surumleri" } as const;
export type AnalysisTool = keyof typeof analysisPaths;
export const analysisTools = Object.keys(analysisPaths) as AnalysisTool[];
export const returnStates = ["all", "net", "reversed", "none"] as const;
export const postingFilters = ["all", "earlier"] as const;
export type PostingFilter = (typeof postingFilters)[number];
export const versionStages = ["all", "inside", "before", "after"] as const;
export const analysisDays = 90;
export type ReturnState = (typeof returnStates)[number];
export type VersionStage = (typeof versionStages)[number];
export type SaleAnchor = { id: string; channel: Channel };
export const analysisInvalid = (message: string): never => { throw new OrderReadError(400, message); };

const pins = ["version", "from", "to", "channel"];
const extra: Record<AnalysisTool, string[]> = {
  channels: ["day", "page"],
  returns: ["through", "q", "state", "page", "sale", "saleChannel", "proofPage", "postings", "postingPage"],
  versions: ["base", "q", "stage", "event", "page"],
};

function int(raw: string | null, label: string, zero = false) {
  if (raw === null || !/^(0|[1-9]\d{0,4})$/.test(raw) || (!zero && raw === "0") || Number(raw) > maxLedgerEvents) return analysisInvalid(`${label} için geçerli bir sayı seçin.`);
  return Number(raw);
}
function validDay(raw: string | null): string {
  if (!raw || !isLedgerDate(raw)) return analysisInvalid("Geçerli işlem tarihleri seçin.");
  return raw;
}
export function analysisOptions(tool: AnalysisTool, search: URLSearchParams) {
  const names = [...pins, ...extra[tool], "format"];
  for (const key of search.keys()) if (!names.includes(key) || search.getAll(key).length !== 1) analysisInvalid("Geçersiz veya tekrarlı analiz filtresi.");
  const format = search.get("format") ?? "json";
  if (format !== "json" && format !== "csv") return analysisInvalid("Geçerli bir rapor biçimi seçin.");
  const pinned = pins.every((key) => search.has(key));
  if (!pinned && search.size) return analysisInvalid("Filtre ve dışa aktarım için sürüm, kanal ve iki tarihi birlikte sabitleyin.");
  let scope: LedgerScope | null = null;
  if (pinned) {
    const from = validDay(search.get("from")), to = validDay(search.get("to"));
    const channel = search.get("channel") as ChannelFilter;
    if (channel !== "all" && !channels.includes(channel)) return analysisInvalid("Geçerli bir kanal seçin.");
    if (to < from || periodDays({ from, to }) > analysisDays) return analysisInvalid(`Sıralı ve en çok ${analysisDays} günlük bir dönem seçin.`);
    scope = { version: int(search.get("version"), "Defter sürümü"), from, to, channel };
  }
  const page = int(search.get("page") ?? "1", "Sayfa"), proofPage = int(search.get("proofPage") ?? "1", "Dayanak sayfası");
  const q = (search.get("q") ?? "").trim().normalize("NFC");
  if ([...q].length > 80 || /[\p{Cc}\p{Cf}\p{Cs}]/u.test(q)) return analysisInvalid("Arama en fazla 80 karakter olabilir ve kontrol karakteri içeremez.");
  const day = search.has("day") ? validDay(search.get("day")) : null;
  if ((day && scope && (day < scope.from || day > scope.to)) || (tool === "channels" && search.has("page") && !day)) return analysisInvalid("Dayanak günü seçili dönem içinde olmalı.");
  const through = tool === "returns" && pinned ? validDay(search.get("through")) : null;
  if (through && scope && through < scope.to) return analysisInvalid("İade gözlem kesimi satış döneminin sonundan önce olamaz.");
  const base = tool === "versions" && pinned ? int(search.get("base"), "İlk sürüm", true) : null;
  if (base !== null && scope && base >= scope.version) return analysisInvalid("İlk sürüm, karşılaştırılan son sürümden küçük olmalı.");
  const state = (search.get("state") ?? "all") as ReturnState, stage = (search.get("stage") ?? "all") as VersionStage;
  const event = (search.get("event") ?? "all") as LedgerKind | "all";
  if (!returnStates.includes(state) || !versionStages.includes(stage) || (event !== "all" && !ledgerKinds.includes(event))) return analysisInvalid("Geçerli bir durum veya kayıt türü seçin.");
  const saleId = search.get("sale"), saleChannel = search.get("saleChannel") as Channel | null;
  let sale: SaleAnchor | null = null;
  if (saleId !== null || saleChannel !== null) {
    if (!saleId || !identifierPattern.test(saleId) || !saleChannel || !channels.includes(saleChannel) || (scope?.channel !== "all" && scope?.channel !== saleChannel)) return analysisInvalid("Satış dayanağı için kesin satış kimliği ve uygun kanal gerekli.");
    sale = { id: saleId, channel: saleChannel };
  }
  if (search.has("proofPage") && !sale) return analysisInvalid("Dayanak sayfası için satış kaydı seçin.");
  const postings = search.get("postings") as PostingFilter | null, postingPage = int(search.get("postingPage") ?? "1", "Dönem iadesi sayfası");
  if ((postings !== null && !postingFilters.includes(postings)) || (search.has("postingPage") && !postings)) return analysisInvalid("Dönem iade kaydı için geçerli bir kapsam seçin.");
  return { tool, scope, format, day, through, base, page, proofPage, q, state, stage, event, sale, postings, postingPage } as const;
}
export type AnalysisOptions = ReturnType<typeof analysisOptions>;
export type AnalysisContext = {
  scope: LedgerScope; head: number; first: LedgerRange | null; earliest: string; latest: string; through: string; base: number;
};
export function analysisContext(options: AnalysisOptions, head: number, earliest: string, latest: string, suggestedCut = latest): AnalysisContext {
  if (options.scope && options.scope.version > head) throw new OrderReadError(404, "Bu defter sürümü bulunamadı.");
  const start = addDays(suggestedCut, -6);
  const scope = options.scope ?? { version: head, channel: "all", from: start < firstLedgerDay ? firstLedgerDay : start, to: suggestedCut };
  return { scope, head, earliest, latest, first: earlierPeriod(scope), through: options.through ?? scope.to, base: options.base ?? Math.max(0, scope.version - 1) };
}

export type AnalysisPathOptions = Partial<Pick<AnalysisOptions,"day" | "through" | "base" | "page" | "proofPage" | "q" | "state" | "stage" | "event" | "sale" | "postings" | "postingPage">> & { scope?: LedgerScope };
export function analysisParams(tool: AnalysisTool, options: AnalysisPathOptions = {}) {
  const q = new URLSearchParams();
  const s = options.scope;
  if (!s?.version) return q;
  for (const [key, value] of Object.entries({ version: s.version, from: s.from, to: s.to, channel: s.channel })) q.set(key, String(value));
  if ((options.page ?? 1) > 1) q.set("page", String(options.page));
  if (tool === "channels") {
    if (options.day) q.set("day", options.day);
  } else {
    if (options.q) q.set("q", options.q);
    if (tool === "returns") {
      q.set("through", options.through ?? s.to);
      if (options.state && options.state !== "all") q.set("state", options.state);
      if (options.postings) {
        q.set("postings", options.postings);
        if ((options.postingPage ?? 1) > 1) q.set("postingPage", String(options.postingPage));
      }
      if (options.sale) {
        q.set("sale", options.sale.id); q.set("saleChannel", options.sale.channel);
        if ((options.proofPage ?? 1) > 1) q.set("proofPage", String(options.proofPage));
      }
    } else {
      q.set("base", String(options.base ?? Math.max(0, s.version - 1)));
      if (options.stage && options.stage !== "all") q.set("stage", options.stage);
      if (options.event && options.event !== "all") q.set("event", options.event);
    }
  }
  return q;
}
export function analysisHref(tool: AnalysisTool, boundary?: DecisionBoundary, options?: AnalysisPathOptions) {
  const query = analysisParams(tool, options);
  if (boundary?.workspace) query.set("workspace", boundary.workspace);
  else if (boundary?.demo) query.set("demo", "1");
  return `${analysisPaths[tool]}${query.size ? `?${query}` : ""}`;
}
export function analysisMode(query: Pick<URLSearchParams,"get" | "getAll" | "keys">, workspace: string | undefined, ready: boolean) {
  const bound = query.get("workspace"), demo = query.get("demo");
  if (query.getAll("workspace").length > 1 || query.getAll("demo").length > 1 || bound === "" || (demo !== null && (bound !== null || demo !== "1")) || query.get("format") !== null || query.get("view") !== null
    || (!bound && !demo && Array.from(query.keys()).some((key) => key !== "demo" && key !== "workspace"))) return "invalid";
  if (!ready) return "loading";
  if (bound && bound !== workspace) return "mismatch";
  return demo === "1" || !workspace ? "demo" : "private";
}
