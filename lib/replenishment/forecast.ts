import type { ForecastModel, Settings } from "./model";

const lookback = 28;
const selectionDays = 14;
const afterSelection = lookback + selectionDays;

/** Forecast integer prefix totals. Units are averaged as integer numerators to avoid ceiling errors on integer means. */
export function forecastPrefix(values: readonly number[], origin: number, horizon: number, model: ForecastModel) {
  const previous = values.slice(origin - lookback, origin);
  const numerators = Array.from({ length: 7 }, (_, day) => previous[day] + previous[day + 7] + previous[day + 14] + previous[day + 21]);
  const total = numerators.reduce((sum, n) => sum + n, 0);
  const divisor = model === "mean" ? lookback : 4;
  let prefix = 0;
  return Array.from({ length: horizon }, (_, offset) => {
    prefix += model === "mean" ? total : numerators[offset % 7];
    return Math.round(prefix / divisor);
  });
}

/** Early dates choose the model. Later origins score its forecast using only the 28 observations prior to each origin. */
export function estimate(values: readonly number[], horizon: number, percentile: Settings["percentile"]) {
  if (horizon < 1 || values.length - horizon < afterSelection) throw new Error("Not enough inventory observations for calibration");
  let meanError = 0, weekdaysError = 0;
  for (let i = lookback; i < afterSelection; i++) {
    meanError += Math.abs(values[i] - forecastPrefix(values, i, 1, "mean")[0]);
    weekdaysError += Math.abs(values[i] - forecastPrefix(values, i, 1, "weekday")[0]);
  }
  const model: ForecastModel = weekdaysError < meanError ? "weekday" : "mean";
  const expected = forecastPrefix(values, values.length, horizon, model);
  const errors: number[][] = Array.from({ length: horizon }, () => []);
  let horizonError = 0;
  for (let origin = afterSelection; origin <= values.length - horizon; origin++) {
    const prefix = forecastPrefix(values, origin, horizon, model);
    let actual = 0;
    for (let day = 0; day < horizon; day++) {
      actual += values[origin + day];
      errors[day].push(actual - prefix[day]);
    }
    horizonError += Math.abs(actual - prefix[horizon - 1]);
  }
  const validationWindows = errors[0].length;
  let bestToDate = 0;
  const buffered = expected.map((units, day) => {
    const e = errors[day].sort((a, b) => a - b);
    const safety = Math.max(0, e[Math.ceil(e.length * percentile / 100) - 1]);
    bestToDate = Math.max(bestToDate, units + safety);
    return bestToDate;
  });
  return {
    model, expected, buffered, validationWindows,
    tuneMae: Math.min(meanError, weekdaysError) / selectionDays,
    baselineMae: meanError / selectionDays, horizonMae: horizonError / validationWindows,
    dailyRate: values.slice(-lookback).reduce((sum, n) => sum + n, 0) / lookback,
    intermittent: values.filter((n) => n > 0).length * 4 < values.length && values.some((n) => n > 0),
  };
}
