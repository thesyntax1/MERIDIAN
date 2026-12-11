const numberToken = Symbol("json-number-token");
type LosslessParse = (input: string, reviver: (key: string, value: unknown, context: { source?: string }) => unknown) => unknown;

export class TrendyolJsonError extends Error {
  constructor(readonly code: "invalid_json" | "duplicate_json_key" | "missing_numeric_source") { super(code); }
}

export const isTrendyolId = (text: unknown): text is string => typeof text === "string" && /^[1-9]\d{0,18}$/.test(text) && BigInt(text) <= 9_223_372_036_854_775_807n;

export function jsonObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) && !(numberToken in value)
    ? value as Record<string, unknown> : null;
}

export function jsonScalarText(value: unknown): string {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && numberToken in value) return (value as { [numberToken]: string })[numberToken];
  return "";
}

/** Input must be byte-bounded by the caller. Never use JSON.parse's rounded number value. */
export function readTrendyolJson(raw: string): unknown {
  const json = raw.replace(/^\uFEFF/, "");
  let parsed: unknown;
  try {
    parsed = (JSON.parse as LosslessParse)(json, (_key, value, context) => {
      if (typeof value !== "number") return value;
      if (!context?.source) throw new TrendyolJsonError("missing_numeric_source");
      return { [numberToken]: context.source };
    });
  } catch (error) {
    if (error instanceof TrendyolJsonError) throw error;
    throw new TrendyolJsonError("invalid_json");
  }

  requireUniqueJsonKeys(json);
  return parsed;
}

/** Scan already-valid JSON, comparing decoded keys so escaped names cannot replace earlier fields. */
export function requireUniqueJsonKeys(json: string) {
  const containers: (Set<string> | null)[] = [];
  let quoted = "";
  for (const [part] of json.matchAll(/"(?:[^"\\]|\\.)*"|[{}\[\]:]/g)) {
    if (part === "{") containers.push(new Set());
    else if (part === "[") containers.push(null);
    else if (part === "}" || part === "]") containers.pop();
    else if (part === ":") {
      const fields = containers[containers.length - 1]!;
      const key = JSON.parse(quoted) as string;
      if (fields.has(key)) throw new TrendyolJsonError("duplicate_json_key");
      fields.add(key);
    } else quoted = part;
  }
}
