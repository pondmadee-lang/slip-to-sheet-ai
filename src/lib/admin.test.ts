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
