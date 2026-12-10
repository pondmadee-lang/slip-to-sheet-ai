import { describe, expect, it } from "vitest";
import { CcpayRejected, MAX_CCPAY_CSV_BYTES, parseCcpayDailyCloseCsv, planAeUpdates } from "./ccpay-csv";

const day = "2026-11-23";
const header = "บัญชี,เลขบัญชี,ธนาคาร,ประเภท,ยอดต้นวัน,ลูกค้าฝาก,ฝากผ่าน GW,แอดมินเติม,บอทโอน,บอทโอนเศษ,แอดมินถอน,ค่าธรรมเนียม,ค่าธรรมเนียมธนาคาร,ยอดปลายวัน,ยอดในระบบตอนนี้";
const number = (i: number) => `0${String(123456700 + i)}`;
const row = (i: number, amount = '"1,234.50"', name = `ทดสอบ${i}`) => `${name},${number(i).slice(0, 3)}-${number(i).slice(3)},BBL,ถอน,100,0,0,0,${amount},27,700,0,0,0,0`;
const csv = (rows: string[]) => ['"สรุปวัน","2026-11-23"', "ถอนสำเร็จ,9999,4 ใบ", "", "ยอดรายบัญชีของเรา", header, ...rows, "", "ถอนสำเร็จ จ่ายด้วยอะไร,ยอด,%", "บอทโอน,9999,100"].join("\r\n");
const all = Array.from({ length: 28 }, (_, i) => row(i, i === 1 ? "0" : '"1,234.50"'));

describe("parseCcpayDailyCloseCsv", () => {
  it("reads บอทโอน of all 28 withdrawal accounts and keeps leading zeros", () => {
    const accounts = parseCcpayDailyCloseCsv("﻿" + csv(all), day);
    expect(accounts).toHaveLength(28);
    expect(accounts[0]).toEqual({ accountName: "ทดสอบ0", accountNumber: "0123456700", amount: 1234.5 });
    expect(accounts[1]!.amount).toBe(0);
  });
  it("rejects wrong day, wrong count, duplicates, swapped headers, malformed amounts and oversized files", () => {
    expect(() => parseCcpayDailyCloseCsv(csv(all), "2026-11-22")).toThrow(/วันที่/);
    expect(() => parseCcpayDailyCloseCsv(csv(all.slice(1)), day)).toThrow(/27 บัญชี/);
    const bad = [csv([]), csv([...all.slice(1), all[2]!]), csv(all).replace("บอทโอน,บอทโอนเศษ", "บอทโอนเศษ,บอทโอน"),
      csv([row(0).replace(",ถอน,", ",ฝาก,"), ...all.slice(1)]),
      ...["", "-12", "1e3", "1.234", "=42"].map((a) => csv([row(0, a), ...all.slice(1)])), "ก".repeat(MAX_CCPAY_CSV_BYTES)];
    for (const text of bad) expect(() => parseCcpayDailyCloseCsv(text, day)).toThrow(CcpayRejected);
  });
});

describe("planAeUpdates", () => {
  const accounts = parseCcpayDailyCloseCsv(csv(all), day);
  const u = ["ชื่อบัญชี", "", ...all.map((_, i) => `นาย ทดสอบ${i} KBANK ${number(i)}`), "อื่น SCB 9999999999"];
  const ae = ["รายการถอน", "", ...all.map((_, i) => (i === 0 ? "-1,234.50" : "")), "-5"];

  it("writes negative บอทโอน only to matched rows and skips values already equal", () => {
    const plan = planAeUpdates(accounts, u, ae);
    expect(plan).toHaveLength(28);
    expect(plan[0]).toMatchObject({ row: 3, amount: -1234.5, changed: false });
    expect(plan[1]).toMatchObject({ row: 4, amount: 0, changed: true });
    expect(plan.some((p) => p.accountNumber === "9999999999")).toBe(false);
  });
  it("stops on wrong headers, missing accounts, name mismatches and duplicate sheet accounts", () => {
    expect(() => planAeUpdates(accounts, ["x", ...u.slice(1)], ae)).toThrow(/คอลัมน์ U/);
    expect(() => planAeUpdates(accounts, u, ["x", ...ae.slice(1)])).toThrow(/คอลัมน์ AE/);
    expect(() => planAeUpdates(accounts, u.slice(0, -2), ae)).toThrow(/ไม่พบบัญชี/);
    expect(() => planAeUpdates(accounts, u.map((v, i) => (i === 2 ? `สมชาย ${number(0)}` : v)), ae)).toThrow(/ชื่อไม่ตรง/);
    expect(() => planAeUpdates(accounts, [...u, u[2]!], ae)).toThrow(/ซ้ำ/);
  });
});
