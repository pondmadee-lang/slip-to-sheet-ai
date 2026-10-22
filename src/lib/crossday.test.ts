import { expect, test } from "vitest";
import { filterCrossDay, DEPOSIT_BOOKMARKLET, filterDeposits } from "./backoffice";
test("cross-day", () => {
  const h = ["เวลาโอน", "เวลาเติม", "สถานะ", "ยอดโอนได้"];
  const r = filterCrossDay({ headers: h, rows: [["2026-10-17 23:58", "2026-10-18 00:02", "เติมเงินแล้ว", "600.11"], ["2026-10-18 10:00", "2026-10-18 10:01", "เติมเงินแล้ว", "50"]] }, "2026-10-18");
  expect(r).toMatchObject({ total: 600.11, count: 1, items: [{ xferDay: "2026-10-17", amount: 600.11 }] });
  expect(DEPOSIT_BOOKMARKLET).not.toContain("FILTER_CROSSDAY");
});

import { test as t2, expect as e2 } from "vitest";
t2("pulling the transfer day first catches a later completion (17 → 20)", () => {
  const h = ["เวลาโอน", "เวลาเติม", "สถานะ", "ยอดโอนได้"];
  const r = filterCrossDay({ headers: h, rows: [["2026-10-17 13:18", "2026-10-20 00:13", "เติมเงินแล้ว", "600.11"]] }, "2026-10-17");
  e2(r.items).toEqual([expect.objectContaining({ xferDay: "2026-10-17", doneDay: "2026-10-20", amount: 600.11 })]);
});

test("opens 600.11 on the 17th without a completion date, without counting it as a deposit", () => {
  const p = { title: "ฝาก", headers: ["เวลาโอน", "เวลาเติม", "สถานะ", "ยอดโอนได้", "To", "ref"], rows: [["2026-10-17 13:18", "0000-00-00 00:00:00", "รอดำเนินการ", "600.11", "KTB/วาสนา/4970679193", "b-6621316"]] };
  expect(filterCrossDay(p, "2026-10-17").items).toEqual([{ xferDay: "2026-10-17", xferTime: "13:18", amount: 600.11, acc: "KTB/วาสนา/4970679193", ref: "b-6621316" }]);
  expect(filterDeposits(p, "2026-10-17").rows).toEqual([]);
  expect(filterCrossDay(p, "2026-10-18").items).toEqual([]);
});

test("excludes cancellations and bonuses from provisional pending", () => {
  const headers = ["เวลาโอน", "เวลาเติม", "สถานะ", "ยอดโอนได้", "รายละเอียด"];
  expect(filterCrossDay({ headers, rows: [["2026-10-17 13:18", "", "ยกเลิก", "600.11", ""], ["2026-10-17 13:18", "", "รอดำเนินการ", "600.11", "bonus-com"]] }, "2026-10-17").count).toBe(0);
});

test("actual deposit bookmark copies unfinished-only source rows for pending", () => {
  const headers = ["เวลาโอน", "เวลาเติม", "สถานะ", "ยอดเงิน", "To", "ref"];
  const rows = [["2026-10-17 13:18", "", "รอดำเนินการ", "600.11", "KTB/วาสนา/4970679193", "b-6621316"]];
  const table = { rows, querySelectorAll: (sel: string) => sel === "thead th" ? headers.map((innerText) => ({ innerText })) : rows.map((r) => ({ cells: r.map((innerText) => ({ innerText })) })) };
  let copied = "";
  new Function("document", "window", "navigator", "prompt", "alert", DEPOSIT_BOOKMARKLET.replace(/^javascript:/, ""))(
    { title: "ฝาก", querySelectorAll: (s: string) => s === "table" ? [table] : [], querySelector: () => null },
    { isSecureContext: true }, { clipboard: { writeText: (text: string) => { copied = text; return Promise.resolve(); } } }, () => "2026-10-17", () => {},
  );
  expect(JSON.parse(copied)).toMatchObject({ rows: [], crossDay: { count: 1, total: 600.11, items: [{ ref: "b-6621316", xferDay: "2026-10-17" }] } });
});
