import { describe, expect, it } from "vitest";
import { FLOATING_DEPOSIT, pendingAmountSchema, pendingValues } from "./pending";

describe("signed pending balances", () => {
  const entry = { author: "ผู้ทำ", time: "19:55", account: "บัญชี", type: "อื่นๆ", detail: "คงค้าง" };
  it("plain 200 stays positive in column S", () => {
    expect(pendingValues({ ...entry, amount: Number("200") })[5]).toBe(200);
  });
  it("explicit +200 stays positive in column S", () => {
    expect(pendingValues({ ...entry, amount: Number("+200") })[5]).toBe(200);
  });
  it("-200 stays negative in column S", () => {
    expect(pendingValues({ ...entry, amount: Number("-200") })[5]).toBe(-200);
  });
  it("accepts signed decimal amounts", () => {
    expect(pendingValues({ ...entry, amount: -200.25 })[5]).toBe(-200.25);
  });
  it("floating deposits write +200 and cannot write a negative amount on create or edit", () => {
    expect(pendingValues({ ...entry, type: FLOATING_DEPOSIT, amount: 200 })[5]).toBe(200);
    expect(() => pendingValues({ ...entry, type: FLOATING_DEPOSIT, amount: -200 })).toThrow("ยอดฝากลอยต้องเป็นบวก");
  });
  it("rejects invalid, zero and out-of-range amounts", () => {
    for (const value of [NaN, Infinity, -Infinity, 0, 100_000_001, -100_000_001]) expect(pendingAmountSchema.safeParse(value).success).toBe(false);
  });
});