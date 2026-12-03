import { describe, expect, it } from "vitest";
import { parseMemo, signMemo } from "../src";

const SIG = "A".repeat(86) + "==";
describe("memo records", () => {
  it("round-trips the signed text exactly", () => {
    const rec = { v: 2, g: "1", f: 5000 };
    const p = parseMemo(`[99] ${signMemo(rec, (b) => (expect(b).toBe(JSON.stringify(rec)), SIG))}`)!;
    expect(p).toEqual({ record: rec, body: JSON.stringify(rec), sig: SIG });
  });
  it("reads unsigned records and ignores everything else", () => {
    expect(parseMemo('[9] vantline:{"v":2}')).toEqual({ record: { v: 2 }, body: '{"v":2}' });
    expect(parseMemo("hello")).toBeNull();
    expect(parseMemo("vantline:{broken}")).toBeNull();
    expect(parseMemo(null)).toBeNull();
  });
});
