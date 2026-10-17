import { describe, it, expect } from "vitest";
import { summarizeMonth, addDepWd, fullMonth, overallNet, standaloneSummary } from "./monthly";

describe("standalone overall net", () => {
  it("adds floating deposits and subtracts credit cuts from the existing net", () => {
    expect(overallNet(-550130, 680.03, 640)).toBe(-550089.97);
  });
  const days = [{ day: "16/10/69", net: -550130 }, { day: "17/10/69", net: -100 }];
  const floating = [{ day: "16/10/69", total: 680.03, count: 1 }, { day: "17/10/69", total: 200, count: 2 }];
  const creditCut = [{ day: "16/10/69", total: 640, count: 1 }, { day: "17/10/69", total: 50, count: 1 }];
  it("includes only the selected day, without leaking the next day's totals", () => {
    expect(standaloneSummary(days.slice(0, 1), floating, creditCut)).toMatchObject({ floating: 680.03, creditCut: 640, overall: -550089.97, floatingCount: 1 });
  });
  it("sums standalone amounts and adjusted net across the month", () => {
    const result = standaloneSummary(days, floating, creditCut);
    expect(result).toMatchObject({ floating: 880.03, creditCut: 690, overall: -550039.97 });
    expect(result.rows[1]).toMatchObject({ floating: 200, creditCut: 50, overall: 50 });
    expect(days[0]?.net).toBe(-550130);
  });
});
describe("addDepWd", () => {
  it("sums deposits and withdrawals per account as positive", () => {
    const r = addDepWd(summarizeMonth([]), [
      { day: "14/10/69", name: "A", deposit: "1,000", withdraw: "" },
      { day: "15/10/69", name: "A", deposit: "500", withdraw: "-200" },
    ]);
    expect(r.accounts[0]).toMatchObject({ name: "A", deposit: 1500, withdraw: 200 });
    expect(r.types.deposit).toBe(1500);
    expect(r.days).toHaveLength(2);
  });
});

describe("complete monthly coverage", () => {
  const tx = { day: "14/10/69", from: "A", fromType: "ย้ายเงิน", out: "-1000", to: "B", toType: "รับเงิน", in: "1000", fee: "-10", status: "สำเร็จ" };
  const rows = [{ day: "14/10/69", name: "A", deposit: "2000", withdraw: "-500", pending: "-200" }];
  it("includes pending charges by account, category and day from AC", () => {
    const r = fullMonth([tx], rows, ["14/10/69"]);
    expect(r.accounts.find((a) => a.name === "A")?.pending).toBe(-200);
    expect(r.types.pending).toBe(-200);
    expect(r.days[0]?.pending).toBe(-200);
  });
  it("keeps deposit and withdrawal separate from cash withdrawal", () => {
    const r = fullMonth([{ ...tx, fromType: "กดเงิน", to: "", toType: "", in: "" }], rows, [tx.day]);
    expect(r.types).toMatchObject({ deposit: 2000, withdraw: 500, withdrawn: 1000 });
  });
  it("preserves the existing net and does not count internal transfer as profit", () => {
    const r = fullMonth([tx], rows, [tx.day]);
    expect(r.accounts.find((a) => a.name === "A")?.net).toBe(-1010);
    expect(r.types.net).toBe(-10);
  });
  it("account daily totals add up to their monthly totals", () => {
    const r = fullMonth([tx, { ...tx, day: "15/10/69" }], [...rows, { ...rows[0], day: "15/10/69", name: "A", deposit: "100", withdraw: "0", pending: "50" }], [tx.day, "15/10/69"]);
    expect(r.accountDays.filter((a) => a.name === "A").reduce((n, a) => n + a.pending, 0)).toBe(-150);
    expect(r.accounts.find((a) => a.name === "A")?.pending).toBe(-150);
    expect(r.types.pending).toBe(-150);
    expect(r.accounts.find((a) => a.name === "A")?.deposit).toBe(2100);
  });
  it("excludes unconfirmed transfers and unassigned pending rows", () => {
    const r = fullMonth([{ ...tx, status: "รอตรวจ" }], [{ ...rows[0], day: tx.day, name: "", deposit: "0", withdraw: "0", pending: "900" }], [tx.day]);
    expect(r.types).toMatchObject({ moved: 0, received: 0, fee: 0, pending: 0 });
  });
  it("includes accounts and days with zero activity", () => {
    const r = fullMonth([], [{ day: tx.day, name: "C", deposit: "", withdraw: "", pending: "" }], [tx.day]);
    expect(r.accounts.map((a) => a.name)).toEqual(["C"]);
    expect(r.days.map((d) => d.day)).toEqual([tx.day]);
  });
});
