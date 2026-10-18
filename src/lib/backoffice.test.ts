import { describe, expect, it } from "vitest";
import { aggregate, guessKind, filterDeposits, importDay, DEPOSIT_BOOKMARKLET } from "./backoffice";
import type { MasterAccount } from "./ledger";

const acc = (row: number, name: string): MasterAccount => {
  const [, bank = "", number = ""] = name.split(" ");
  return { row, name, bank, number, carry: 0, received: 0, cashIn: 0, moved: 0, withdrawn: 0, fee: 0, outstanding: 0, deposits: "", withdrawals: "", net: 0, status: "", group: "" } as MasterAccount;
};
const accounts = [acc(2, "อัครพล BBL 0988423331"), acc(3, "สุกัญญา KBANK 2211233640")];
const p = {
  title: "รายการถอน",
  headers: ["Datetime", "Username", "โอนจากธนาคาร", "ยอดโอนได้"],
  rows: [
    ["x", "a", "BBL/อัครพล กันธา ( 2 )/0988423331", "200.00"],
    ["x", "b", "BBL/อัครพล กันธา ( 2 )/0988423331", "1,500.00"],
    ["x", "c", "kbank/สุกัญญา พันพึ่ง 5/2211233640", "1,600.00"],
    ["x", "d", "BBL/ใครไม่รู้/1111111111", "50.00"],
  ],
};

describe("back-office aggregate", () => {
  it("sums per account by account number", () => {
    const r = aggregate(p, accounts);
    expect(r.totals.find((t) => t.name.startsWith("อัครพล"))?.amount).toBe(1700);
    expect(r.totals.find((t) => t.name.startsWith("สุกัญญา"))?.amount).toBe(1600);
  });
  it("reports unknown accounts", () => {
    expect(aggregate(p, accounts).unmatched).toEqual([{ cell: "BBL/ใครไม่รู้/1111111111", amount: 50 }]);
  });
  it("guesses withdraw page from title", () => {
    expect(guessKind("Matching รายการถอน")).toBe("withdraw");
    expect(guessKind("รายการเติมเงิน")).toBe("deposit");
  });
});

describe("deposit page format", () => {
  it("reads 'to:bank number/name' cells", () => {
    const d = { title: "รายการธนาคาร", headers: ["ID", "Amount", "To"], rows: [
      ["1", "49.29", "to:kbank 2211233640/สุกัญญา (5)"],
      ["2", "100.71", "to:kbank 2211233640/สุกัญญา (5)"],
    ] };
    expect(aggregate(d, accounts).totals[0]?.amount).toBe(150);
  });
});

describe("deposit import boundaries", () => {
  const payload = { title: "รายการเติมเงิน", headers: ["เวลาโอน", "เวลาเติม", "สถานะ", "รายละเอียด", "To", "ยอดเงิน"], rows: [
    ["2026-10-16 20:10:00", "2026-10-17 05:07:44", "เติมเงินแล้ว", "", "to:kbank 2211233640/สุกัญญา", "200"],
    ["2026-10-15 23:59:00", "2026-10-16 00:00:00", "เติมเงินแล้ว", "", "to:kbank 2211233640/สุกัญญา", "100"],
    ["2026-10-16 12:00:00", "2026-10-16 23:59:59", "เติมเงินแล้ว", "", "to:kbank 2211233640/สุกัญญา", "50"],
  ] };
  it("uses transfer date first, so a transfer on the 17th filled on the 18th counts on the 17th only", () => {
    const late = { ...payload, rows: [["2026-10-17 13:18:00", "2026-10-18 00:13:10", "เติมเงินแล้ว", "direct", "to:kbank 2211233640/สุกัญญา", "600.11"]] };
    expect(aggregate(filterDeposits(late, "2026-10-17"), accounts).totals[0]?.amount).toBe(600.11);
    expect(filterDeposits(late, "2026-10-18").rows).toEqual([]);
  });
  it("falls back to fill date when transfer time is zero", () => {
    const zero = { ...payload, rows: [["0000-00-00 00:00:00", "2026-10-18 00:13:10", "เติมเงินแล้ว", "", "to:kbank 2211233640/สุกัญญา", "80"]] };
    expect(filterDeposits(zero, "2026-10-18").rows.length).toBe(1);
  });
  it("groups by transfer date across the selected calendar day", () => {
    expect(aggregate(filterDeposits(payload, "2026-10-16"), accounts).totals[0]?.amount).toBe(250);
    expect(filterDeposits(payload, "2026-10-16").depositFilter).toMatchObject({ version: 1, day: "2026-10-16", included: 2, excluded: 1 });
  });
  it("counts only completed top-ups when status exists", () => {
    const rows = payload.rows.slice(1).map((r, i) => r.map((v, c) => c === 2 && i === 1 ? "รอดำเนินการ" : v));
    expect(aggregate(filterDeposits({ ...payload, rows }, "2026-10-15"), accounts).totals[0]?.amount).toBe(100);
  });
  it("excludes bonus-com and Thai bonus rows", () => {
    const rows = payload.rows.slice(1).map((r, i) => r.map((v, c) => c === 3 ? (i ? "โบนัส" : "bonus-com") : v));
    expect(filterDeposits({ ...payload, rows }, "2026-10-16").rows).toEqual([]);
  });
  it("never substitutes transfer time for missing fill time", () => {
    expect(() => filterDeposits({ ...payload, headers: payload.headers.map((h) => h === "เวลาเติม" ? "อื่น" : h) }, "2026-10-16")).toThrow("เวลาเติม");
  });
  it("rejects legacy pre-summed deposits and summaries from another day", () => {
    expect(() => filterDeposits({ ...payload, summed: true }, "2026-10-16")).toThrow();
    const filtered = { ...filterDeposits(payload, "2026-10-16"), summed: true };
    expect(() => filterDeposits(filtered, "2026-10-17")).toThrow();
    expect(filterDeposits(filtered, "2026-10-16")).toBe(filtered);
  });
  it("maps Buddhist sheet date to fill date", () => {
    expect(importDay("16/10/69")).toBe("2026-10-16");
    expect(importDay("161069")).toBe("2026-10-16");
  });
  it("executes the actual deposit bookmark and copies only eligible rows", () => {
    const cells = (row: string[]) => ({ cells: row.map((innerText) => ({ innerText })) });
    const table = { rows: payload.rows, querySelectorAll: (selector: string) => selector === "thead th" ? payload.headers.map((innerText) => ({ innerText })) : payload.rows.map(cells) };
    let copied = "";
    const document = { title: payload.title, querySelectorAll: (selector: string) => selector === "table" ? [table] : [], querySelector: () => null };
    const run = new Function("document", "window", "navigator", "prompt", "alert", DEPOSIT_BOOKMARKLET.replace(/^javascript:/, ""));
    run(document, { isSecureContext: true }, { clipboard: { writeText: (text: string) => { copied = text; return Promise.resolve(); } } }, () => "2026-10-16", () => {});
    const result = JSON.parse(copied);
    expect(result.rows).toEqual([["to:kbank 2211233640/สุกัญญา", "250", "2"]]);
    expect(aggregate(filterDeposits(result, "2026-10-16"), accounts).totals[0]?.amount).toBe(250);
  });
});

import { filterFloating as ff, FLOATING_BOOKMARKLET as FB } from "./backoffice";
describe("filterFloating (SOS)", () => {
  const headers = ["ID", "เวลาโอน", "รายละเอียด", "To", "ยอดเงิน", "เวลาเติม", "สถานะ"];
  const row = (to: string, amt: string, fill = "2026-10-16 10:00:00", st = "เติมเงินแล้ว", det = "SOS-add-credit", xfer = "0000-00-00 00:00:00") => ["1", xfer, det, to, amt, fill, st];
  it("sums only completed rows without an account on the fill day = 680.03", () => {
    const rows = [row("", "100.01"), row("", "140.01"), row("", "240.00"), row("", "100.00"), row("", "50.00"), row("", "50.01"),
      row("to:ktb 7870520187/ดวงใจ", "200.02"), row("", "99", "2026-10-17 05:00:00"), row("", "77", undefined, "ยกเลิก"), row("", "55", undefined, undefined, "bonus-com")];
    expect(ff({ headers, rows }, "2026-10-16")).toMatchObject({ total: 680.03, count: 6 });
  });
  it("counts only rows whose transfer time is 0000-00-00 00:00:00", () => {
    const rows = [row("", "100.01"), row("", "300", undefined, undefined, undefined, "2026-10-16 18:55:00")];
    expect(ff({ headers, rows }, "2026-10-16")).toMatchObject({ total: 100.01, count: 1 });
  });
  it("embeds the filter in the bookmark", () => { expect(FB).toContain("เวลาเติม"); expect(FB.startsWith("javascript:")).toBe(true); });
});

import { BOOKMARKLET as WB } from "./backoffice";
describe("withdraw bookmark credit cut", () => {
  it("sums rows without a bank account as ตัดเครดิต from ยอดถอน, not into any account", () => {
    const headers = ["Username", "โอนจากธนาคาร", "ยอดถอน", "ยอดโอนได้"];
    const rows = [["a", "BBL/อัครพล/0988423331", "200", "200"], ["b", "", "300", "0"], ["c", "-", "150.5", "0"]];
    const cells = (row: string[]) => ({ cells: row.map((innerText) => ({ innerText })) });
    const table = { rows, querySelectorAll: (sel: string) => sel === "thead th" ? headers.map((innerText) => ({ innerText })) : rows.map(cells) };
    let copied = "";
    const document = { title: "รายการถอน", querySelectorAll: (sel: string) => sel === "table" ? [table] : [], querySelector: () => null };
    new Function("document", "window", "navigator", "prompt", "alert", WB.replace(/^javascript:/, ""))(document, { isSecureContext: true }, { clipboard: { writeText: (t: string) => { copied = t; return Promise.resolve(); } } }, () => "", () => {});
    const r = JSON.parse(copied);
    expect(r.creditCut).toEqual({ total: 450.5, count: 2 });
    expect(aggregate(r, accounts).totals).toEqual([expect.objectContaining({ amount: 200 })]);
  });
});

import { filterDeposits as fd2 } from "./backoffice";
import { it as it2, expect as ex2 } from "vitest";
it2("marks transfers made on the day but filled the next day as late, still included", () => {
  const p = { title: "", headers: ["เวลาโอน", "เวลาเติม", "สถานะ", "ยอดเงิน"], rows: [
    ["2026-10-17 13:18:00", "2026-10-18 00:13:10", "เติมเงินแล้ว", "600.11"],
    ["2026-10-17 10:00:00", "2026-10-17 10:01:00", "เติมเงินแล้ว", "100"],
  ] };
  const r = fd2(p, "2026-10-17");
  ex2(r.rows.length).toBe(2);
  ex2(r.depositFilter?.late).toEqual({ total: 600.11, count: 1 });
});
