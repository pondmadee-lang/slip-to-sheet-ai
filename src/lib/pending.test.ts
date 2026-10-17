import { describe, expect, it } from "vitest";
import { CREDIT_CUT, FLOATING_DEPOSIT, isImportedCreditCut, isImportedFloating, pendingAmountSchema, pendingValues } from "./pending";

describe("manual credit cuts", () => {
  const entry = { author: "ผู้ทำ", time: "07:20", account: "บัญชีจริง", type: CREDIT_CUT, detail: "ตัดเครดิตด้วยมือ", amount: 200 };
  it("uses a standalone marker instead of any bank account", () => {
    expect(pendingValues(entry).slice(2)).toEqual(["ตัดเครดิต", "ตัดเครดิต", "ตัดเครดิตด้วยมือ", 200]);
  });
  it("rejects negative cuts for both create and edit", () => {
    expect(() => pendingValues({ ...entry, amount: -200 })).toThrow("ยอดตัดเครดิตต้องเป็นบวก");
  });
  it("protects manual rows from imported replacement or clearing", () => {
    expect(isImportedCreditCut(pendingValues(entry))).toBe(false);
    expect(isImportedCreditCut(["นำเข้า", "", CREDIT_CUT, CREDIT_CUT, "จากรายการถอน", 640])).toBe(true);
  });
});

describe("signed pending balances", () => {
  it("only replaces imported SOS floating rows, protecting manual deposits and credit cuts", () => {
    expect(isImportedFloating(["นำเข้า", "", "ฝากลอย", "ฝากลอย", "จากรายการเติมเงิน SOS", 680.03])).toBe(true);
    expect(isImportedFloating(["ผู้ทำ", "", "ฝากลอย", "ฝากลอย", "จากรายการเติมเงิน SOS", 680.03])).toBe(false);
    expect(isImportedFloating(["นำเข้า", "", "ฝากลอย", "ฝากลอย", "ฝากด้วยมือ", 680.03])).toBe(false);
    expect(isImportedFloating(["นำเข้า", "", "ตัดเครดิต", "ตัดเครดิต", "จากรายการถอน", 640])).toBe(false);
  });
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
import { describe as d2, it as i2, expect as e2 } from "vitest";
import { pendingValues as pv, floatingTotal as ft } from "./pending";
d2("floating deposit not credited to an account", () => {
  i2("column P is the floating marker, not the chosen account", () => {
    e2(pv({ author: "a", time: "10:00", account: "สกุญญา", type: "ฝากลอย", detail: "x", amount: 500 })[2]).toBe("ฝากลอย");
  });
  i2("sums only floating rows", () => {
    e2(ft([{ type: "ฝากลอย", amount: "1,000" }, { type: "อื่นๆ", amount: 50 }, { type: "ฝากลอย", amount: 200.5 }])).toEqual({ total: 1200.5, count: 2 });
  });
});
