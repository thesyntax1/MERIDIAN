import type { BalanceDay, BalanceTrack, CashSettings } from "./model";

export type CashDayFlows = Omit<BalanceDay, "baseBalance" | "stressBalance">;

/** Close the base and stress tracks over the same ordered daily cash flows. */
export function closeCashDays(opening: number, days: readonly CashDayFlows[]): BalanceDay[] {
  let baseBalance = opening, stressBalance = opening;
  return days.map(({ date, committed, baseExpected, stressExpected, out }) => {
    baseBalance += committed + baseExpected - out;
    stressBalance += committed + stressExpected - out;
    return { date, committed, baseExpected, stressExpected, out, baseBalance, stressBalance };
  });
}

export function cashPosition(settings: CashSettings, days: readonly BalanceDay[], track: "base" | "stress"): BalanceTrack {
  const { asOf, opening, floor } = settings;
  let minimum = opening, minDay = asOf, firstBelow = opening < floor ? asOf : null, daysBelow = 0, expectedIn = 0, closing = opening;
  for (const day of days) {
    closing = track === "base" ? day.baseBalance : day.stressBalance;
    expectedIn += track === "base" ? day.baseExpected : day.stressExpected;
    if (closing < minimum) { minimum = closing; minDay = day.date; }
    if (closing < floor) { firstBelow ??= day.date; daysBelow++; }
  }
  return { closing, minimum, minDay, firstBelow, daysBelow, gap: Math.max(0, floor - minimum), expectedIn };
}
