import { describe, expect, it } from "vitest";
import { balanceComparison, closingDate, matchBalanceAccount } from "./ledger";

const accounts = [{ name: "A", bank: "KKP", number: "0123456789" }, { name: "B", bank: "SCB", number: "0123456789" }];
describe("closing evidence", () => {
  it("requires one explicit real date and supports Thai and Gregorian years", () => {
    expect(closingDate("ปิดยอด 02/11/69")).toBe("02/11/69");
    expect(closingDate("ปิดยอด 02/11/2569")).toBe("02/11/69");
    expect(closingDate("ปิดยอด 02/11/2026")).toBe("02/11/69");
    for (const caption of ["", "31/11/69", "29/02/69", "02/11/69 03/11/69"]) expect(closingDate(caption)).toBeNull();
  });
  it("uses exact visible positions, bank and unique identity, preserving leading zero", () => {
    expect(matchBalanceAccount("KKP", "012-3-45678-9", accounts)?.name).toBe("A");
    expect(matchBalanceAccount("KKP", "xxx-x-x6789-x", accounts)).toBeNull();
    expect(matchBalanceAccount("KKP", "xxx-x-xx678-9", accounts)?.name).toBe("A");
    expect(matchBalanceAccount("SCB", "6789", accounts)?.name).toBe("B");
    expect(matchBalanceAccount("KKP", "789", accounts)).toBeNull();
    expect(matchBalanceAccount(null, "6789", accounts)).toBeNull();
    expect(matchBalanceAccount("KKP", "6789", [...accounts, { name: "C", bank: "KKP", number: "9999996789" }])).toBeNull();
  });
  it("compares integer satang and never treats missing/error values as zero", () => {
    expect(balanceComparison("1,234.50", 1234.5)).toEqual({ status: "matched", difference: 0 });
    expect(balanceComparison("1,234.50", 1234.51)).toEqual({ status: "mismatched", difference: 0.01 });
    expect(balanceComparison("-10.00", -10).status).toBe("matched");
    expect(balanceComparison("0.00", 0).status).toBe("matched");
    for (const value of ["", "#REF!", "—"]) expect(balanceComparison(value, 0).status).toBe("unreadable");
    expect(balanceComparison("0", null).status).toBe("unreadable");
  });
});
