import { describe, expect, it } from "vitest";
import { dailyRangeTotals, rangeTabs, tabISO } from "./daily-comparison";

describe("home custom date comparison", () => {
  it("includes both selected boundaries and excludes other days", () => {
    expect(rangeTabs(["15/10/69", "16/10/69", "17/10/69", "18/10/69"], "2026-10-16", "2026-10-17")).toEqual(["16/10/69", "17/10/69"]);
  });
  it("sorts cross-month ranges chronologically and supports legacy tabs", () => {
    expect(tabISO("161069")).toBe("2026-10-16");
    expect(rangeTabs(["01/11/69", "30/10/69", "31/10/69", "02/11/69"], "2026-10-31", "2026-11-01")).toEqual(["31/10/69", "01/11/69"]);
  });
  it("adds floating deposits, subtracts credit cuts, and preserves AF daily net", () => {
    const day = (net: string, floating: number, cut: number) => ({ headers: [{ column: "AF" }], rows: [{ values: [net] }], floating: { total: floating }, creditCut: { total: cut } });
    expect(dailyRangeTotals([day("1,000", 680.03, 100), day("-200", 50, 25)])).toEqual({ floating: 730.03, creditCut: -125, grand: 1405.03, days: 2 });
  });
  it("does not silently reverse invalid ranges or invent missing days", () => {
    expect(rangeTabs(["16/10/69"], "2026-10-17", "2026-10-16")).toEqual([]);
    expect(dailyRangeTotals([])).toEqual({ floating: 0, creditCut: 0, grand: 0, days: 0 });
  });
});