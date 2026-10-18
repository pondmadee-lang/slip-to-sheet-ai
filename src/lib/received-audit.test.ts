import { describe, expect, it } from "vitest";
import { auditReceivedDay } from "./received-audit";
const name = "สราวุธ GSB 020492724503";
const tx = (type = "รับเงิน", status = "สำเร็จ", to = name, amount = "20,000.00") => ["kim", "17:32", "", "อภัสรา", "ย้ายเงิน", "", "-20,000.00", to, type, amount, "-35.00", status];
describe("received audit", () => {
  it("finds missing I214 without losing the 20000 amount", () => {
    const rows = Array.from({ length: 212 }, () => [] as string[]);
    rows.push(tx(""));
    expect(auditReceivedDay("17/10/69", rows, [[name, "GSB", "", "0"]])).toEqual([expect.objectContaining({ row: 214, amount: 20000, kind: "transaction" })]);
  });
  it("accepts corrected received entry and 20000 sheet sum", () => {
    expect(auditReceivedDay("17/10/69", [tx()], [[name, "GSB", "", "20,000.00"]])).toEqual([]);
  });
  it("flags destination absent from the daily account block", () => {
    expect(auditReceivedDay("17/10/69", [tx()], [])[0]?.reasons).toContain("บัญชีปลายทางไม่ตรงกับรายชื่อ U ของวันนั้น");
  });
  it("reports pending status as excluded rather than included", () => {
    const results = auditReceivedDay("17/10/69", [tx("รับเงิน", "รอตรวจ")], [[name, "GSB", "", "0"]]);
    expect(results).toHaveLength(1);
    expect(results[0]?.reasons).toContain("L2: รอตรวจ — ไม่ใช่ สำเร็จ");
  });
  it("detects sheet total mismatch separately", () => {
    expect(auditReceivedDay("17/10/69", [tx()], [[name, "GSB", "", "0"]])[0]).toMatchObject({ kind: "account", amount: 20000 });
  });
  it("does not treat cash withdrawals or negative balances as missing receipts", () => {
    expect(auditReceivedDay("17/10/69", [["kim", "", "", name, "กดเงิน", "", "-20000"]], [[name, "GSB", "-20000", "0"]])).toEqual([]);
  });
  it("flags missing calculated incoming value without writing J", () => {
    expect(auditReceivedDay("17/10/69", [tx("รับเงิน", "สำเร็จ", name, "")], [[name, "GSB", "", "0"]])[0]).toMatchObject({ amount: 20000, kind: "transaction" });
  });
});