import { PAY_METHODS, safeLink, type PayMethod } from "../engine/money";
import { parsePayNow } from "../engine/paynow";

/** How someone gets paid, as typed. detail is the PayNow number, bank details or link (nothing for cash). */
export interface PayValue { method: PayMethod | null; detail: string }

export const payFromProfile = (p: { pay_method?: PayMethod | null; pay_detail?: string | null; paynow?: string | null } | null | undefined): PayValue => {
  const method = p?.pay_method ?? (p?.paynow ? "paynow" : null);
  return { method, detail: method === "paynow" ? p?.paynow || "" : p?.pay_detail || "" };
};

/** What the API takes. */
export const payBody = (v: PayValue) => ({ pay_method: v.method, pay_detail: v.method === "cash" ? null : v.detail.trim() || null });

export function payError(v: PayValue): string {
  const t = v.detail.trim();
  if (!t || !v.method) return "";
  if (v.method === "paynow" && !parsePayNow(t)) return "Enter an 8-digit Singapore mobile (starting 8 or 9) or a UEN.";
  if (v.method === "link" && !safeLink(t)) return "A payment link starts with https://";
  return "";
}

/**
 * Pick PayNow, bank transfer, payment link or cash, then the detail. PayNow is Singapore only, so it is listed
 * first only when the home currency is SGD.
 */
export default function PayFields({ value, onChange, idp = "pay", currency = "SGD", legend = "How do friends pay you?" }:
  { value: PayValue; onChange: (v: PayValue) => void; idp?: string; currency?: string; legend?: string }) {
  const list = currency === "SGD" ? PAY_METHODS : [...PAY_METHODS.filter((m) => m.id !== "paynow"), PAY_METHODS[0]];
  const err = payError(value);
  const m = PAY_METHODS.find((x) => x.id === value.method);
  return (
    <fieldset className="payfields">
      <legend className="lbl">{legend}</legend>
      <div className="paypick" role="radiogroup" aria-label={legend}>
        {list.map((x) => (
          <button type="button" key={x.id} role="radio" aria-checked={value.method === x.id}
            onClick={() => onChange({ method: x.id, detail: value.method === x.id ? value.detail : "" })}>{x.label}</button>
        ))}
      </div>
      {m && <span className="small muted">{m.hint}</span>}
      {value.method && value.method !== "cash" && (
        <>
          <label className="sr" htmlFor={`${idp}_d`}>{m?.label} details</label>
          <input id={`${idp}_d`} value={value.detail} maxLength={value.method === "paynow" ? 20 : 120} aria-invalid={!!err}
            inputMode={value.method === "paynow" ? "tel" : value.method === "link" ? "url" : "text"}
            placeholder={{ paynow: "9123 4567", bank: "e.g. Vietcombank 0123 456 789", link: "https://", cash: "" }[value.method]}
            onChange={(e) => onChange({ ...value, detail: e.target.value })} />
          {err && <p className="err">{err}</p>}
        </>
      )}
    </fieldset>
  );
}
