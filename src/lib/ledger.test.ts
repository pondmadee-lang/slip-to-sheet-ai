import { describe, expect, it } from "vitest";
import { closingDate, matchAccount, matchesSlipQuery, parseCommand, resolveCode, tabNameFor, type LedgerTx, type MasterAccount } from "./ledger";

describe("closing day at 01:00 Bangkok", () => {
  it.each([
    ["2026-11-03T00:59:59+07:00", "02/11/69"],
    ["2026-11-03T01:00:00+07:00", "03/11/69"],
    ["2026-11-03T23:59:59+07:00", "03/11/69"],
    ["2026-11-04T00:59:59+07:00", "03/11/69"],
    ["2026-11-04T01:00:00+07:00", "04/11/69"],
    ["2027-01-01T00:30:00+07:00", "31/12/69"],
    ["2028-03-01T00:30:00+07:00", "29/02/71"],
  ])("assigns %s to %s", (time, day) => {
    expect(closingDate("", new Date(time))).toBe(day);
  });
  it("uses explicit historical dates and rejects invalid or ambiguous overrides", () => {
    const sent = new Date("2026-11-04T00:30:00+07:00");
    expect(closingDate("ปิดยอด 01/11/69", sent)).toBe("01/11/69");
    expect(closingDate("ยอด 1,213.15 บัญชี 664-8-54889-4", sent)).toBe("03/11/69");
    for (const caption of ["31/11/69", "02/11/69 03/11/69", "ปิดยอด 3/11/69", "ปิดยอด 03-11-69"])
      expect(closingDate(caption, sent)).toBeNull();
    expect(closingDate("", new Date(NaN))).toBeNull();
  });
});

const acc = (row: number, name: string, code?: string): MasterAccount => {
  const [, bank = "", number = ""] = name.split(" ");
  return { row, name, bank, number, code, carry: 0, received: 0, cashIn: 0, moved: 0, withdrawn: 0, fee: 0, outstanding: 0, deposits: "", withdrawals: "", net: 0, status: "", group: "" };
};
const list = [acc(2, "สุกัญญา KBANK 2211233640", "3364"), acc(34, "ธเนศ SCB 1852306624")];

describe("ledger rules", () => {
  it("names the daily tab ววดดปป in Bangkok time (15 Oct 2026 → 151069)", () => {
    expect(tabNameFor(new Date("2026-10-14T22:30:00Z"))).toBe("15/10/69");
  });
  it("parses U34 02.54 1000 as a 1,000 withdrawal at 02:54 from row 34", () => {
    expect(parseCommand("U34 02.54 1000")).toEqual({ kind: "withdraw", row: 34, time: "02:54", amount: 1000 });
  });
  it("parses U34 02.54 1000 20 as a withdrawal with a 20 baht fee", () => {
    expect(parseCommand("U34 02.54 1000 20")).toEqual({ kind: "withdraw", row: 34, time: "02:54", amount: 1000, fee: 20 });
  });
  it("parses U34 1000 20 as amount + fee without time", () => {
    expect(parseCommand("U34 1000 20")).toEqual({ kind: "withdraw", row: 34, time: undefined, amount: 1000, fee: 20 });
  });
  it("parses 3955 10000 0992 as a 10,000 transfer", () => {
    expect(parseCommand("3955 10000 0992")).toEqual({ kind: "transfer", fromCode: "3955", toCode: "0992", amount: 10000, time: undefined });
  });
  it("matches a masked slip number through the 4-digit mapping code", () => {
    expect(matchAccount(list, { number: "xxx-x-x3364-x", bank: "กสิกรไทย" })?.row).toBe(2);
  });
  it("resolves a code by last 4 digits when no mapping code exists", () => {
    expect(resolveCode(list, "6624")?.row).toBe(34);
  });
});

describe("slip mapping by bank", () => {
  const banks = [acc(2, "สุกัญญา KBANK 2211233640"), acc(34, "ธเนศ SCB 1852306624"), acc(40, "มานี KTB 9876543210")];
  it("KBANK slips show digits 6-9 (xxx-x-x3364-x)", () => {
    expect(matchAccount(banks, { number: "xxx-x-x3364-x", bank: "KBANK" })?.row).toBe(2);
  });
  it("SCB slips show the last 4 digits", () => {
    expect(matchAccount(banks, { number: "xxx-xxx662-4".replace("662-4", "6624"), bank: "SCB" })?.row).toBe(34);
  });
  it("KTB slips show the last 4 digits", () => {
    expect(matchAccount(banks, { number: "xxx-x-xx321-0".replace("321-0", "3210"), bank: "กรุงไทย" })?.row).toBe(40);
  });
});

describe("mask format follows the sender's bank", () => {
  const banks = [acc(2, "สุกัญญา KBANK 2211233640"), acc(34, "ธเนศ SCB 1852306624")];
  it("SCB slip to KBANK shows the KBANK account's last 4 (3640)", () => {
    expect(matchAccount(banks, { number: "xxx-xxx-3640", bank: "KBANK", issuer: "SCB" })?.row).toBe(2);
  });
  it("KBANK slip to SCB shows the SCB account's digits 6-9 (0662)", () => {
    expect(matchAccount(banks, { number: "xxx-x-x0662-x", bank: "SCB", issuer: "KBANK" })?.row).toBe(34);
  });
});

import { previousDailyTab } from "./ledger";
describe("previousDailyTab", () => {
  it("picks latest tab before today", () => {
    expect(previousDailyTab(["ต้นฉบับ", "131069", "141069", "151069"], "151069")).toBe("141069");
  });
  it("crosses month boundary", () => {
    expect(previousDailyTab(["300969", "011069"], "011069")).toBe("300969");
  });
});

import { nextDailyTab as _next } from "./ledger";
test("nextDailyTab rolls over month end", () => {
  expect(_next(["301069", "311069", "ต้นฉบับ"], "151069")).toBe("01/11/69");
  expect(_next(["151069"], "151069")).toBe("16/10/69");
});
test("nextDailyTab rolls over the Buddhist year from the latest tab, not from today", () => {
  expect(_next(["31/12/69", "ต้นฉบับ"], "15/11/69")).toBe("01/01/70");
  expect(_next(["311269"], "01/01/70")).toBe("01/01/70");
  expect(_next(["14/11/69"], "14/11/69")).toBe("15/11/69");
});

describe("5-digit slip mapping + quick commands", () => {
  const banks = [acc(2, "สุกัญญา KBANK 2211233640"), acc(34, "ธเนศ SCB 1852306624"), acc(50, "ออม GSB 020123456789")];
  it("KBANK slip to GSB uses first 4 of last 5 (5678)", () => {
    expect(matchAccount(banks, { number: "xxx-x-x5678-x", bank: "GSB", issuer: "KBANK" })?.row).toBe(50);
  });
  it("SCB slip to GSB uses last 4 (6789)", () => {
    expect(matchAccount(banks, { number: "xxx-xxx-6789", bank: "GSB", issuer: "SCB" })?.row).toBe(50);
  });
  it("commands resolve by last 4 even for KBANK (3640)", () => {
    expect(resolveCode([acc(2, "สุกัญญา KBANK 2211233640", "3364")], "3640")?.row).toBe(2);
  });
  it("W 3955 1000 20 12.00 = withdraw with fee and time", () => {
    expect(parseCommand("W 3955 1000 20 12.00")).toEqual({ kind: "withdrawCode", code: "3955", amount: 1000, fee: 20, time: "12:00" });
  });
  it("W 3955 -1000 12.00 = time, no fee", () => {
    expect(parseCommand("W 3955 -1000 12.00")).toEqual({ kind: "withdrawCode", code: "3955", amount: 1000, time: "12:00" });
  });
  it("-3955 0992 1000 12.00 = transfer", () => {
    expect(parseCommand("-3955 0992 1000 12.00")).toEqual({ kind: "transfer", fromCode: "3955", toCode: "0992", amount: 1000, time: "12:00" });
  });
  it("N ปอน 0992 ซื้อผัดไท 200 = pending expense", () => {
    expect(parseCommand("N ปอน 0992 ซื้อผัดไท 200")).toEqual({ kind: "pending", author: "ปอน", code: "0992", detail: "ซื้อผัดไท", amount: 200, time: undefined });
  });
});

describe("bank filter splits colliding KBANK-slip keys", () => {
  const banks = [acc(2, "จักร์พันธ์ KBANK 1234575770"), acc(3, "จิตชยา BBL 9876575779"), acc(4, "จันทร์ทิรา KTB 1111178646"), acc(5, "วาสนา KTB 2222278642")];
  it("7577 to BBL picks จิตชยา", () => {
    expect(matchAccount(banks, { number: "xxx-x-x7577-x", bank: "กรุงเทพ", issuer: "KBANK" })?.row).toBe(3);
  });
  it("7577 to KBANK picks จักร์พันธ์", () => {
    expect(matchAccount(banks, { number: "xxx-x-x7577-x", bank: "KBANK", issuer: "KBANK" })?.row).toBe(2);
  });
  it("7864 both KTB stays unresolved (รอตรวจ)", () => {
    expect(matchAccount(banks, { number: "xxx-x-x7864-x", bank: "KTB", issuer: "KBANK" })).toBeNull();
  });
});

const slip = (over: Partial<LedgerTx> = {}): LedgerTx => ({
  row: 12,
  author: "บอท",
  time: "14:30",
  note: "[KBANK] REF:AbC12345",
  from: "สุกัญญา KBANK 2211233640",
  fromType: "ย้ายเงิน",
  out: "-1,500.00",
  to: "ธเนศ SCB 1852306624",
  toType: "รับเงิน",
  in: "1,500.00",
  fee: "-5",
  status: "สำเร็จ",
  ...over,
});

describe("home slip query", () => {
  it("matches every row when the query is empty or blank", () => {
    expect(matchesSlipQuery(slip(), "")).toBe(true);
    expect(matchesSlipQuery(slip(), "   ")).toBe(true);
  });

  it("matches a reference token by substring, ignoring case and a pasted REF: prefix", () => {
    expect(matchesSlipQuery(slip(), "abc123")).toBe(true);
    expect(matchesSlipQuery(slip(), "REF:AbC12345")).toBe(true);
    expect(matchesSlipQuery(slip(), "ref:")).toBe(false);
    expect(matchesSlipQuery(slip({ note: "โอนมือ" }), "abc")).toBe(false);
  });

  it("matches the bank code in brackets", () => {
    expect(matchesSlipQuery(slip({ note: "[KBANK] REF:AbC12345", from: "", to: "" }), "kbank")).toBe(true);
    expect(matchesSlipQuery(slip({ note: "[KBANK] REF:AbC12345", from: "", to: "" }), "[KBANK]")).toBe(true);
  });

  it("matches amount and fee by exact magnitude and keeps 150 off 1,500", () => {
    const row = slip({ out: "-1,500.00", in: "1500", fee: "-5.00" });
    expect(matchesSlipQuery(row, "1,500")).toBe(true);
    expect(matchesSlipQuery(row, "1500.00")).toBe(true);
    expect(matchesSlipQuery(row, "-1500")).toBe(true);
    expect(matchesSlipQuery(slip({ out: "1", in: "", fee: "-5.00", note: "", from: "", to: "", time: "08:00", row: 99 }), "5")).toBe(true);
    expect(matchesSlipQuery(row, "150")).toBe(false);
    expect(matchesSlipQuery(row, "15000")).toBe(false);
    expect(matchesSlipQuery(slip({ out: "1,500.004", in: "", fee: "-" }), "1500")).toBe(true);
    expect(matchesSlipQuery(slip({ out: "1,500.01", in: "", fee: "-" }), "1500")).toBe(false);
  });

  it("does not treat a dash or blank fee as zero", () => {
    const bare = { note: "", from: "", to: "", time: "08:00", row: 99 };
    expect(matchesSlipQuery(slip({ ...bare, out: "-1,500", in: "1,500", fee: "-" }), "0")).toBe(false);
    expect(matchesSlipQuery(slip({ ...bare, out: "", in: "", fee: "" }), "0")).toBe(false);
    expect(matchesSlipQuery(slip({ ...bare, out: "0", in: "", fee: "-" }), "0")).toBe(true);
  });

  it("matches from and to by name, bank, or account digits", () => {
    expect(matchesSlipQuery(slip(), "สุกัญญา")).toBe(true);
    expect(matchesSlipQuery(slip(), "scb")).toBe(true);
    expect(matchesSlipQuery(slip(), "3364")).toBe(true);
    expect(matchesSlipQuery(slip(), "1852306624")).toBe(true);
    expect(matchesSlipQuery(slip({ from: "", to: "" }), "สุกัญญา")).toBe(false);
  });

  it("matches HH:MM exactly and HH as that hour", () => {
    expect(matchesSlipQuery(slip({ time: "14:30" }), "14:30")).toBe(true);
    expect(matchesSlipQuery(slip({ time: "14:30" }), "14")).toBe(true);
    expect(matchesSlipQuery(slip({ time: "14:30", row: 99, out: "8", in: "", fee: "-", note: "", from: "", to: "" }), "14:31")).toBe(false);
    expect(matchesSlipQuery(slip({ time: "09:05", row: 99, out: "8", in: "", fee: "-", note: "", from: "", to: "" }), "09")).toBe(true);
    expect(matchesSlipQuery(slip({ time: "09:05", row: 99, out: "8", in: "", fee: "-", note: "", from: "", to: "" }), "9")).toBe(false);
  });

  it("matches a bare sheet row and ignores a comma-formatted amount as a row", () => {
    expect(matchesSlipQuery(slip({ row: 12, time: "08:00", out: "9", in: "", fee: "-", note: "", from: "", to: "" }), "12")).toBe(true);
    expect(matchesSlipQuery(slip({ row: 12, time: "08:00", out: "9", in: "", fee: "-", note: "", from: "", to: "" }), "1,500")).toBe(false);
  });
});
