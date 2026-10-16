import { describe, expect, it } from "vitest";
import { summarizeMonth } from "./monthly";
import { findFormulaErrors, shiftRows } from "./formulas";

const tx = (o: Partial<Parameters<typeof summarizeMonth>[0][number]>) => ({ day: "011069", from: "", fromType: "", out: "", to: "", toType: "", in: "", fee: "", status: "สำเร็จ", ...o });

describe("monthly summary", () => {
  it("a 1,000 transfer A→B counts as moved for A and received for B", () => {
    const r = summarizeMonth([tx({ from: "A", fromType: "ย้ายเงิน", out: "-1,000", to: "B", toType: "รับเงิน", in: "1000" })]);
    expect(r.accounts.find((a) => a.name === "A")?.moved).toBe(1000);
    expect(r.accounts.find((a) => a.name === "B")?.received).toBe(1000);
  });
  it("ignores rows whose status is not สำเร็จ", () => {
    const r = summarizeMonth([tx({ from: "A", fromType: "กดเงิน", out: "-500", status: "" })]);
    expect(r.types.withdrawn).toBe(0);
  });
  it("net = received - moved - withdrawn - fee", () => {
    const r = summarizeMonth([
      tx({ to: "A", toType: "รับเงิน", in: "2000" }),
      tx({ from: "A", fromType: "กดเงิน", out: "-500", fee: "-10" }),
    ]);
    expect(r.accounts.find((a) => a.name === "A")?.net).toBe(1490);
  });
});

describe("formula repair", () => {
  it("shifts relative rows but keeps $-anchored rows", () => {
    expect(shiftRows("=A4+$B$2+C4", 1)).toBe("=A5+$B$2+C5");
  });
  it("suggests the ต้นฉบับ formula for a broken daily-tab cell", () => {
    const r = findFormulaErrors("151069", [["=#REF!+1"]], [["#REF!"]], [["=A2+1"]]);
    expect(r[0]?.suggestion).toBe("=A2+1");
  });
  it("flags typed values below an ARRAYFORMULA #REF! as blockers", () => {
    const r = findFormulaErrors("151069", [["=ARRAYFORMULA(-G2:G9)"], ["10000"], [""]], [["#REF!"], ["10000"], [""]], null);
    expect(r[0]?.blockers).toEqual(["A2"]);
  });
});

import { checkToday } from "./checks";
describe("today checks", () => {
  const base = { row: 3, author: "บอท", time: "10:00", note: "", fromType: "ย้ายเงิน", out: "-100", toType: "รับเงิน", in: "100", fee: "", status: "สำเร็จ" };
  const acc = (name: string, net = 0) => ({ row: 2, name, bank: "SCB", number: "", carry: 0, received: 0, cashIn: 0, moved: 0, withdrawn: 0, fee: 0, outstanding: 0, deposits: "", withdrawals: "", net, status: "", group: "" });
  it("flags a destination account missing from column U", () => {
    const w = checkToday([acc("A")], [{ ...base, from: "A", to: "ZZ" }]);
    expect(w.some((x) => x.level === "error" && x.row === 3)).toBe(true);
  });
  it("negative balances are normal and do not trigger warnings", () => {
    expect(checkToday([acc("A", -5)], [])).toEqual([]);
  });
});
