import { describe, expect, it } from "vitest";
import { monthlySignedAmount } from "./monthly-display";

describe("monthly amount signs", () => {
  it("transfers are negative", () => { expect(monthlySignedAmount("moved", 43431744)).toBe(-43431744); });
  it("cash withdrawals are negative", () => { expect(monthlySignedAmount("withdrawn", 5897800)).toBe(-5897800); });
  it("withdrawals are negative, including merged credit cuts", () => { expect(monthlySignedAmount("withdraw", 1000 + 200)).toBe(-1200); });
  it("credit cuts are negative outgoing amounts", () => { expect(monthlySignedAmount("creditCut", 200)).toBe(-200); });
  it("fees are negative", () => { expect(monthlySignedAmount("fee", 3165)).toBe(-3165); });
  it("positive pending stays positive", () => { expect(monthlySignedAmount("pending", 300)).toBe(300); });
  it("negative pending stays negative", () => { expect(monthlySignedAmount("pending", -309112.53)).toBe(-309112.53); });
  it("deposits stay positive", () => { expect(monthlySignedAmount("deposit", 680.03)).toBe(680.03); });
  it("received money stays positive", () => { expect(monthlySignedAmount("received", 2000)).toBe(2000); });
  it("net is not recomputed or negated", () => { expect(monthlySignedAmount("net", -6080965)).toBe(-6080965); });
  it("zero does not become negative zero", () => { expect(monthlySignedAmount("withdraw", 0)).toBe(0); });
});