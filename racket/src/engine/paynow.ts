// PayNow QR payload (SGQR / EMVCo merchant-presented format).
// The payee shows this QR; the payer scans it in their banking app with the amount filled in.

const tlv = (id: string, value: string) => id + String(value.length).padStart(2, "0") + value;

/** CRC-16/CCITT-FALSE, as required by EMVCo field 63. */
export function crc16(s: string): string {
  let crc = 0xffff;
  for (let i = 0; i < s.length; i++) {
    crc ^= s.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

export interface PayNowTarget { type: "mobile" | "uen"; value: string }

/** Reads what a user typed: an SG mobile (8 digits starting 8 or 9, optional +65) or a UEN. */
export function parsePayNow(raw: string | null | undefined): PayNowTarget | null {
  if (!raw) return null;
  const s = raw.replace(/[\s-]/g, "").toUpperCase();
  const m = s.match(/^(?:\+?65)?([89]\d{7})$/);
  if (m) return { type: "mobile", value: "+65" + m[1] };
  if (/^[0-9A-Z]{9,10}$/.test(s) && /[A-Z]$/.test(s)) return { type: "uen", value: s };
  return null;
}

export function payNowPayload(opts: { target: PayNowTarget; amount?: number; name: string; reference?: string; editable?: boolean }): string {
  const { target, amount, name, reference } = opts;
  const editable = opts.editable ?? false;
  const merchant =
    tlv("00", "SG.PAYNOW") +
    tlv("01", target.type === "mobile" ? "0" : "2") +
    tlv("02", target.value) +
    tlv("03", editable ? "1" : "0");
  let p =
    tlv("00", "01") +
    tlv("01", amount ? "12" : "11") +
    tlv("26", merchant) +
    tlv("52", "0000") +
    tlv("53", "702") +
    (amount ? tlv("54", amount.toFixed(2)) : "") +
    tlv("58", "SG") +
    tlv("59", (name || "NA").replace(/[^\x20-\x7E]/g, "").slice(0, 25) || "NA") +
    tlv("60", "Singapore") +
    (reference ? tlv("62", tlv("01", reference.replace(/[^\x20-\x7E]/g, "").slice(0, 25))) : "");
  p += "6304";
  return p + crc16(p);
}
