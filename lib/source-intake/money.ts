// An explicit v1 allowlist. Unknown codes are not assumed to have two fractional digits.
export const sourceCurrencyDigits = {
  TRY: 2, EUR: 2, USD: 2, GBP: 2, JPY: 0, CAD: 2, AUD: 2, AED: 2, SAR: 2, QAR: 2, KWD: 3, BHD: 3, OMR: 3,
  PLN: 2, RON: 2, CZK: 2, SEK: 2, NOK: 2, DKK: 2, CHF: 2, MXN: 2, BRL: 2, INR: 2, SGD: 2, HKD: 2, KRW: 0, EGP: 2, ZAR: 2,
} as const;
export type SourceCurrency = keyof typeof sourceCurrencyDigits;
export type SourceMoney = { currency: SourceCurrency; original: string; canonical: string; minor: bigint | null };
export const isSourceCurrency = (code: string): code is SourceCurrency => Object.hasOwn(sourceCurrencyDigits, code);

/** Preserve the source decimal. Return null minor units rather than rounding fractional minor units away. */
export function parseSourceMoney(currency: SourceCurrency, text: string): SourceMoney | null {
  const parts = /^(-?)(0|[1-9][0-9]{0,20})(?:\.([0-9]{1,12}))?$/.exec(text);
  if (!parts || parts[0] !== text) return null;
  const [, sign, whole, originalFraction = ""] = parts;
  const fraction = originalFraction.replace(/0+$/, "");
  const negative = sign === "-" && (whole !== "0" || fraction !== "");
  const canonical = `${negative ? "-" : ""}${whole}${fraction ? `.${fraction}` : ""}`;
  const digits = sourceCurrencyDigits[currency];
  const magnitude = fraction.length > digits ? null : BigInt(whole) * 10n ** BigInt(digits) + BigInt(fraction.padEnd(digits, "0") || "0");
  return { currency, original: text, canonical, minor: magnitude === null ? null : negative ? -magnitude : magnitude };
}
