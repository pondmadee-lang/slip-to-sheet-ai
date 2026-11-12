import { describe, expect, it } from "vitest";
import {
  activeAccountFormula,
  activeOptionRequests,
  specialAccountFormula,
} from "./active-account-options";

describe("day-aware direct-sheet dropdowns", () => {
  it("freezes the daily date, including a copied next day", () => {
    expect(activeAccountFormula("12/11/69")).toContain("daykey,691112");
    expect(activeAccountFormula("13/11/69")).toContain("daykey,691113");
    expect(activeAccountFormula("12/11/69")).not.toContain("TODAY()");
    expect(activeAccountFormula("template")).toContain("TODAY()");
  });
  it("matches full numbers and bank, aliases, and close-inclusive reopen-exclusive intervals", () => {
    const formula = activeAccountFormula("12/11/69");
    expect(formula).toContain("[0-9]{6,20}$");
    expect(formula).toContain("*(rbanks=");
    expect(formula).toContain("*(starts<=daykey)*((ends=0)+(daykey<ends))");
    expect(formula).toContain("FIND(CHAR(34)&SUBSTITUTE");
    expect(formula).toContain("K\\+");
    expect(formula).toContain("บัญชีปิดใช้งาน");
  });
  it("writes helper formulas and validations only, never balances or transactions", () => {
    const req = activeOptionRequests(25, "12/11/69") as any[];
    expect(req).toHaveLength(5);
    expect(req.slice(0, 2).map((r) => r.repeatCell.range.startColumnIndex)).toEqual([35, 36]);
    expect(req.slice(2).map((r) => r.setDataValidation.range.startColumnIndex)).toEqual([3, 7, 15]);
    expect(JSON.stringify(req)).not.toContain("ต้นฉบับ");
    expect(JSON.stringify(req)).toContain("$AK$2:$AK$534");
    expect(JSON.stringify(req)).toContain("$AJ$2:$AJ$534");
    expect(specialAccountFormula).toContain('"ฝากลอย";"ตัดเครดิต"');
  });
  it("rejects arbitrary tab/formula injection and handles legacy compact date", () => {
    expect(() => activeOptionRequests(1, "x")).toThrow();
    expect(() => activeAccountFormula('12/11/69"')).toThrow();
    expect(JSON.stringify(activeOptionRequests(1, "121169"))).toContain("daykey,691112");
  });
  it("has balanced formula parentheses outside string literals", () => {
    let level = 0,
      quoted = false;
    for (const char of activeAccountFormula("12/11/69")) {
      if (char === '"') quoted = !quoted;
      if (!quoted && char === "(") level++;
      if (!quoted && char === ")") level--;
      expect(level).toBeGreaterThanOrEqual(0);
    }
    expect(level).toBe(0);
  });
});
