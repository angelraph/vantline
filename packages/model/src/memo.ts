/**
 * Vantline's on-chain records are SPL memos: `vantline:{...,"s":"<signature>"}`. Anyone can send a
 * transaction that mentions our accounts and carries a memo of their own, and the fast way to read
 * memos doesn't say who signed them, so each record is also signed inside the text.
 */
export const MEMO_PREFIX = "vantline:";

/** The record as signed text. `sign` returns a base64 ed25519 signature of its input. */
export function signMemo(record: Record<string, unknown>, sign: (body: string) => string): string {
  const body = JSON.stringify(record);
  return `${MEMO_PREFIX}${body.slice(0, -1)}${body === "{}" ? "" : ","}"s":"${sign(body)}"}`;
}

export interface ParsedMemo {
  record: Record<string, any>;
  /** The signed text and its signature, when there is one. */
  body: string;
  sig?: string;
}

/** Reads the first Vantline record in a memo string such as "[123] vantline:{...}". */
export function parseMemo(text: string | null | undefined): ParsedMemo | null {
  const at = text?.indexOf(`${MEMO_PREFIX}{`) ?? -1;
  if (at < 0) return null;
  const raw = text!.slice(at + MEMO_PREFIX.length);
  const json = raw.slice(0, raw.lastIndexOf("}") + 1);
  try {
    const record = JSON.parse(json);
    const m = /,"s":"([A-Za-z0-9+/=]{88})"\}$/.exec(json);
    if (!m) return { record, body: json };
    delete record.s;
    return { record, body: `${json.slice(0, m.index)}}`, sig: m[1] };
  } catch {
    return null;
  }
}
