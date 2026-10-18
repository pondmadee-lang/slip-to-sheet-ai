import { describe, expect, it } from "vitest";
import { checkedTransactionRow } from "./transaction-write";
const transfer = ["kim", "17:32", "", "อภัสรา", "ย้ายเงิน", "", -20000, "สราวุธ GSB 020492724503", "", "", -35, "สำเร็จ"];
describe("incoming write guard", () => {
  it("fills missing I with รับเงิน before writing", () => {
    const r = checkedTransactionRow(transfer);
    expect(r[8]).toBe("รับเงิน");
    expect(r[9]).toBe("");
    expect(transfer[8]).toBe("");
  });
  it("rejects a conflicting incoming type", () => {
    const r = [...transfer]; r[8] = "กดเงิน";
    expect(() => checkedTransactionRow(r)).toThrow("รายการโอนเข้าต้องระบุ รับเงิน ในช่อง I");
  });
  it("keeps cash withdrawals without an incoming leg", () => {
    const r = [...transfer]; r[4] = "กดเงิน"; r[7] = "";
    expect(checkedTransactionRow(r)[8]).toBe("");
  });
});