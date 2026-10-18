import { describe, expect, it } from "vitest";
import { combinedSummary, summaryExtras } from "./summary-extras";
describe("summary-only extras", () => {
  it("adds 100 floating to 10000 deposits", () => expect(combinedSummary(10000, 0, 100, 0).deposit).toBe(10100));
  it("profit is merged deposits minus merged withdrawals, not account net", () => expect(combinedSummary(10000, 8000, 100, 200).profit).toBe(1900));
  it("profit preserves losses", () => expect(combinedSummary(10000, 12000, 100, 200).profit).toBe(-2100));
  it("equal merged deposits and withdrawals have zero profit", () => expect(combinedSummary(10000, 10000, 100, 100).profit).toBe(0));
  it("includes credit cuts as negative withdrawals", () => expect(combinedSummary(0, 10000, 0, 100).withdraw).toBe(-10100));
  it("legacy negative credit cuts still increase outgoing withdrawals", () => expect(summaryExtras("16/10/69", [], [["ตัดเครดิต", "", "-640"]]).creditCut.total).toBe(640));
  it("reimport replaces legacy total without double counting", () => expect(summaryExtras("16/10/69", [["16/10/69", "floating", "100", "5"]], [["ฝากลอย", "", "80"]]).floating).toEqual({ total: 100, count: 5 }));
  it("preserves existing totals for days not replaced", () => expect(summaryExtras("17/10/69", [["16/10/69", "floating", "100", "5"]], [["ฝากลอย", "", "80"]]).floating.total).toBe(80));
});