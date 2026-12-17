/**
 * Money and locale. Every amount belongs to one round's currency and is shown with its code ("SGD 16", "VND 250,000"),
 * never a bare "$". GolfShou never holds or moves money: this only formats what players owe each other.
 */

/** Currencies a round can be played in. digits = decimals shown and kept (none for VND, JPY, KRW, IDR, TWD). */
export const CURRENCIES: { code: string; name: string; digits: number }[] = [
  { code: "SGD", name: "Singapore dollar", digits: 2 },
  { code: "VND", name: "Vietnamese dong", digits: 0 },
  { code: "MYR", name: "Malaysian ringgit", digits: 2 },
  { code: "THB", name: "Thai baht", digits: 2 },
  { code: "IDR", name: "Indonesian rupiah", digits: 0 },
  { code: "PHP", name: "Philippine peso", digits: 2 },
  { code: "HKD", name: "Hong Kong dollar", digits: 2 },
  { code: "CNY", name: "Chinese yuan", digits: 2 },
  { code: "TWD", name: "New Taiwan dollar", digits: 0 },
  { code: "JPY", name: "Japanese yen", digits: 0 },
  { code: "KRW", name: "South Korean won", digits: 0 },
  { code: "INR", name: "Indian rupee", digits: 2 },
  { code: "AUD", name: "Australian dollar", digits: 2 },
  { code: "NZD", name: "New Zealand dollar", digits: 2 },
  { code: "USD", name: "US dollar", digits: 2 },
  { code: "GBP", name: "British pound", digits: 2 },
  { code: "EUR", name: "Euro", digits: 2 },
];
const BY_CODE = new Map(CURRENCIES.map((c) => [c.code, c]));
export const DEFAULT_CURRENCY = "SGD";

export const isCurrency = (c: unknown): c is string => typeof c === "string" && BY_CODE.has(c);
export const currencyOr = (c: unknown, fallback = DEFAULT_CURRENCY) => (isCurrency(c) ? c : fallback);
export const digitsOf = (c: string | null | undefined) => BY_CODE.get(c || "")?.digits ?? 2;

/** Rounds to the currency's smallest unit shown (whole dong, cents for dollars). */
export function roundMoney(v: number, c: string | null | undefined): number {
  const f = 10 ** digitsOf(c);
  return Math.round(v * f) / f;
}

/** "SGD 16", "SGD 16.50", "VND 250,000". Always the absolute amount; see signedMoney for +/−. */
export function fmtMoney(v: number, c: string | null | undefined): string {
  const code = currencyOr(c);
  const d = digitsOf(code);
  const a = Math.abs(roundMoney(v, code));
  const frac = d > 0 && Math.round(a * 100) % 100 !== 0;
  return `${code} ${a.toLocaleString("en-US", { minimumFractionDigits: frac ? d : 0, maximumFractionDigits: d })}`;
}
/** "+SGD 16", "−VND 50,000", "SGD 0". */
export function signedMoney(v: number, c: string | null | undefined): string {
  const r = roundMoney(v, c);
  return (r > 0 ? "+" : r < 0 ? "−" : "") + fmtMoney(r, c);
}

/** Country (ISO 3166 alpha-2) to the currency played there. */
const REGION: Record<string, string> = {
  SG: "SGD", VN: "VND", MY: "MYR", TH: "THB", ID: "IDR", PH: "PHP", HK: "HKD", CN: "CNY", TW: "TWD", JP: "JPY",
  KR: "KRW", IN: "INR", AU: "AUD", NZ: "NZD", US: "USD", GB: "GBP",
  ...Object.fromEntries("AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK".split(" ").map((r) => [r, "EUR"])),
};
export const currencyForCountry = (cc: string | null | undefined) => (cc ? REGION[cc.toUpperCase()] : undefined);

/** The phone's region from its language setting ("en-SG" → SGD); SGD when the phone doesn't say. */
export function currencyForLocale(locale: string | null | undefined): string {
  const m = /[-_]([A-Za-z]{2})\b/.exec(locale || "");
  return (m && currencyForCountry(m[1])) || DEFAULT_CURRENCY;
}

/* ------------------------------------------------------------ how a player gets paid */

export type PayMethod = "paynow" | "bank" | "link" | "cash";
export const PAY_METHODS: { id: PayMethod; label: string; hint: string }[] = [
  { id: "paynow", label: "PayNow", hint: "Singapore only. Mobile number or UEN." },
  { id: "bank", label: "Bank transfer", hint: "Bank name and account number, as friends should type it." },
  { id: "link", label: "Payment link", hint: "A link friends can open to pay you." },
  { id: "cash", label: "Cash", hint: "Settle in person." },
];
export const isPayMethod = (m: unknown): m is PayMethod => m === "paynow" || m === "bank" || m === "link" || m === "cash";
export const payLabel = (m: PayMethod | null | undefined) => PAY_METHODS.find((x) => x.id === m)?.label ?? "Not set";

/** A player's method, reading older rows that only have a PayNow number as PayNow. */
export function payMethodOf(p: { pay_method?: string | null; paynow?: string | null }): PayMethod | null {
  if (isPayMethod(p.pay_method)) return p.pay_method;
  return p.paynow ? "paynow" : null;
}

/** A payment link must be https so it can't run script when opened. */
export const safeLink = (s: string | null | undefined): string | null => {
  try { const u = new URL((s || "").trim()); return u.protocol === "https:" ? u.toString() : null; } catch { return null; }
};

/* ------------------------------------------------------------ lengths */

export type LengthUnit = "m" | "yd";
const YD_PER_M = 1.0936133;
export const toUnit = (v: number, from: LengthUnit, to: LengthUnit) =>
  Math.round(from === to ? v : to === "yd" ? v * YD_PER_M : v / YD_PER_M);
export const fmtLength = (v: number, unit: LengthUnit) => `${v.toLocaleString("en-US")} ${unit === "m" ? "m" : "yd"}`;
