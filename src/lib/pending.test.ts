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

import { netWithExtras as nwe } from "./pending";
import { describe as d2, it as i2, expect as e2 } from "vitest";
d2("netWithExtras", () => {
  i2("adds floating deposits and subtracts credit cuts", () => { e2(nwe(1000, 680.03, 450.5)).toBe(1229.53); });
  i2("treats a negative-stored credit cut the same as positive", () => { e2(nwe(0, 0, -200)).toBe(-200); });
});
