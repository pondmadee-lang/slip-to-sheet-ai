import { describe, expect, it } from "vitest";
import { latestSlips, sheetDaily, visibleSlips } from "./daily-review";
describe("daily sheet review", () => {
  it("keeps the requested columns, zero accounts, blanks and signed sheet values", () => {
    const result = sheetDaily([["บัญชี", "ธนาคาร", "ยก", "เข้า", "เงินสด", "ย้าย", "กด", "fee", "ค้าง", "ฝาก", "ถอน", "สุทธิ"], ["A", "KTB", "", "0", "99", "-200", "-10", "#REF!", "", "100", "-50", "-160"], ["B", "KTB"]]);
    expect(result.headers.map((h) => h.column)).toEqual(["U", "V", "W", "X", "Z", "AA", "AB", "AC", "AD", "AE", "AF"]);
    expect(result.rows[0]?.values).toEqual(["A", "KTB", "", "0", "-200", "-10", "#REF!", "", "100", "-50", "-160"]);
    expect(result.rows[1]?.values[0]).toBe("B");
  });
  it("hides duplicates and non-slips but retains failed images", () => {
    const rows = ["ซ้ำ", "ไม่ใช่สลิป", "อ่านไม่สำเร็จ"].map((status, i) => ["16/10/69", "10:00", String(i), status]);
    expect(visibleSlips(latestSlips(rows, "16/10/69")).map((e) => e.result)).toEqual(["อ่านไม่สำเร็จ"]);
  });
  it("keeps equal message IDs from separate chats and the latest attempt", () => {
    const r = (chat: string, result: string) => ["16/10/69", "10:00", "1", result, "", "", "", "", "", chat, "file"];
    expect(latestSlips([r("a", "รับรูป"), r("b", "อ่านไม่สำเร็จ"), r("a", "บันทึก"), r("a", "รับรูป")], "16/10/69").map((e) => e.result)).toEqual(["บันทึก", "อ่านไม่สำเร็จ"]);
  });
});