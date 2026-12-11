import {
  compareText, eventKey, expectedCash, isSource, keyOf, LedgerError, maxLedgerEvents, refundDirection,
  type Allocation, type InputRow, type LedgerEvent, type Refund, type Sale, type SourceEvent,
} from "./model";

export type LedgerBook<Row extends InputRow = InputRow> = { rows: Row[]; byKey: Map<string, Row> };

// PostgreSQL jsonb does not preserve object key ordering. Compare normalized values, not serialization order.
export const eventIdentity = (event: LedgerEvent) => JSON.stringify(Object.entries(event).sort(([a], [b]) => compareText(a, b)));
const describe = (row: InputRow) => `${row.origin.file} · kayıt ${row.origin.row} · ${row.event.id}`;
function invalid(row: InputRow, code: string, message: string): never {
  throw new LedgerError(code, `${describe(row)}: ${message}`, row.origin);
}

export function mergeLedger<Row extends InputRow>(existing: Row[], incoming: InputRow[]) {
  const byKey = new Map<string, InputRow>(existing.map((row) => [keyOf(row.event), row]));
  let duplicates = 0;
  const added: InputRow[] = [];
  for (const row of incoming) {
    const key = keyOf(row.event);
    const prior = byKey.get(key);
    if (prior) {
      if (eventIdentity(prior.event) !== eventIdentity(row.event)) invalid(row, "conflict", "Bu olay kimliği farklı içerikle var. Kaynağı düzeltin; var olan olay üzerine yazılmaz.");
      duplicates++;
      continue;
    }
    byKey.set(key, row);
    added.push(row);
  }
  if (byKey.size > maxLedgerEvents) throw new LedgerError("limit", "Pilot defteri 30.000 hareket sınırına ulaştı.");
  return { added, duplicates, book: openBook([...existing, ...added]) };
}

type DayDelta = { date: string; units: number; amount: number; row: InputRow };
function addDay(list: Map<string, Map<string, DayDelta>>, key: string, row: InputRow, amount: number, units = 0) {
  let days = list.get(key);
  if (!days) { days = new Map(); list.set(key, days); }
  let delta = days.get(row.event.date);
  if (!delta) { delta = { date: row.event.date, amount: 0, units: 0, row }; days.set(row.event.date, delta); }
  delta.amount += amount;
  delta.units += units;
}
const byDay = (deltas: Map<string, DayDelta>) => [...deltas.values()].sort((a, b) => compareText(a.date, b.date));

export function openBook<Row extends InputRow>(input: Row[]): LedgerBook<Row> {
  if (input.length > maxLedgerEvents) throw new LedgerError("limit", "Pilot defteri 30.000 hareket sınırını aşıyor.");
  const byKey = new Map<string, Row>();
  const orderLines = new Set<string>();
  for (const row of input) {
    const event = row.event;
    const key = keyOf(event);
    if (byKey.has(key)) invalid(row, "duplicate", "Bir olay defterde yalnızca bir kez yer alabilir.");
    byKey.set(key, row);
    if (event.kind === "sale") {
      const line = `${event.channel}:${event.orderId}:${event.lineId}`;
      if (orderLines.has(line)) invalid(row, "line", "Aynı kanal, sipariş ve satır daha önce başka bir satış kimliğiyle kaydedilmiş.");
      orderLines.add(line);
    }
  }
  const saleTotals = new Map<string, Map<string, DayDelta>>();
  const refundCredits = new Map<string, { amount: number; units: number }>();
  const allocationCredits = new Map<string, number>();
  const allocationDays = new Map<string, Map<string, DayDelta>>();
  const cogsDays = new Map<string, Map<string, DayDelta>>();
  for (const row of input) {
    const event = row.event;
    if (event.kind === "sale" || event.kind === "statement" || event.kind === "transfer") continue;
    if (event.kind === "refund" || (event.kind === "charge" && event.saleId)) {
      const saleKey = eventKey("sale", event.channel, event.saleId!);
      const sale = byKey.get(saleKey)?.event;
      if (sale?.kind !== "sale" || event.date < sale.date) invalid(row, "sale-anchor", "Aynı kanalda, bu tarihten önce veya bu tarihte kayıtlı bir satış gerekli.");
      if (event.kind === "refund") {
        if (event.reverses) {
          const ref = eventKey("refund", event.channel, event.reverses);
          const original = byKey.get(ref)?.event;
          if (original?.kind !== "refund" || original.reverses || original.saleId !== event.saleId || original.date > event.date) invalid(row, "refund-reversal", "İptal, aynı satışa bağlı önceki bir iade olmalı.");
          const credit = refundCredits.get(ref) ?? { amount: 0, units: 0 };
          credit.amount += event.amount;
          credit.units += event.units;
          if (credit.amount > original.amount || credit.units > original.units) invalid(row, "refund-reversal", "İptaller özgün iade tutarını veya adedini aşamaz.");
          refundCredits.set(ref, credit);
        }
        addDay(saleTotals, saleKey, row, event.amount * refundDirection(event), event.units * refundDirection(event));
      } else if (event.category === "cogs") addDay(cogsDays, saleKey, row, event.amount);
      continue;
    }
    if (event.kind === "allocation") {
      const sourceKey = eventKey(event.sourceKind, event.channel, event.sourceId);
      const source = byKey.get(sourceKey)?.event;
      if (!source || !isSource(source) || event.date < source.date) invalid(row, "allocation-anchor", "Dağıtım, aynı kanalda kayıtlı bir nakit olayına ve geçerli tarihe bağlanmalı.");
      const available = expectedCash(source);
      if (!available) invalid(row, "allocation-cash", "Bu olay pazaryerinden tahsil edilecek bir tutar içermiyor.");
      const direction = Math.sign(available);
      if (event.reverses) {
        const ref = eventKey("allocation", event.channel, event.reverses);
        const original = byKey.get(ref)?.event;
        if (original?.kind !== "allocation" || original.reverses || original.date > event.date || original.batchId !== event.batchId || original.sourceId !== event.sourceId || original.sourceKind !== event.sourceKind || Math.sign(event.amount) !== -Math.sign(original.amount)) invalid(row, "allocation-reversal", "İptal, aynı hakediş ve kaynağa bağlı eski dağıtımın ters işaretli kaydı olmalı.");
        const credited = (allocationCredits.get(ref) ?? 0) + Math.abs(event.amount);
        if (credited > Math.abs(original.amount)) invalid(row, "allocation-reversal", "İptaller özgün dağıtım tutarını aşamaz.");
        allocationCredits.set(ref, credited);
      } else if (Math.sign(event.amount) !== direction) invalid(row, "allocation-sign", "Dağıtımın işareti kaynak nakit hareketiyle aynı olmalı.");
      addDay(allocationDays, sourceKey, row, direction * event.amount);
    }
  }
  for (const [saleKey, days] of saleTotals) {
    const sale = byKey.get(saleKey)!.event as Sale;
    let amount = 0, units = 0;
    for (const delta of byDay(days)) {
      amount += delta.amount; units += delta.units;
      if (amount > sale.gross - sale.discount || units > sale.units || amount < 0 || units < 0) invalid(delta.row, "refund-balance", "Günün sonundaki kümülatif iade satış tutarını veya adedini aşıyor.");
    }
  }
  for (const days of cogsDays.values()) {
    let total = 0;
    for (const delta of byDay(days)) {
      total += delta.amount;
      if (total < 0) invalid(delta.row, "cogs-balance", "Ürün maliyeti iadesi kayıtlı maliyeti aşıyor.");
    }
  }
  for (const [sourceKey, days] of allocationDays) {
    const cap = Math.abs(expectedCash(byKey.get(sourceKey)!.event as SourceEvent));
    let reserved = 0;
    for (const delta of byDay(days)) {
      reserved += delta.amount;
      if (reserved < 0 || reserved > cap) invalid(delta.row, "allocation-balance", "Kümülatif dağıtım kaynak tutarını aşıyor. Fazla dağıtım ikinci kez ödenebilir sayılmaz.");
    }
  }
  return { byKey, rows: [...input].sort((a, b) => compareText(a.event.date, b.event.date) || compareText(keyOf(a.event), keyOf(b.event))) };
}
