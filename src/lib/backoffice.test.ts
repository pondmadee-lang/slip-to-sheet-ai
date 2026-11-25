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
  it("does not match a full account number by its last 4 digits", () => {
    const sheet = [acc(2, "อรุณ BBL 1111224378"), acc(3, "พงศ์นรินทร์ KBANK 2241163760")];
    const result = aggregate(
      {
        title: "รายการถอน",
        headers: ["โอนจากธนาคาร", "ยอดถอน"],
        rows: [
          ["cc2pay/CC2PAY Auto/9779304378", "681690"],
          ["BBL/อรุณ/9779304378", "10"],
          ["kbank/พงศ์นรินทร์ ...(5 )/2241163760", "500"],
        ],
      },
      sheet,
    );
    expect(result.totals).toEqual([
      expect.objectContaining({ name: "พงศ์นรินทร์ KBANK 2241163760", amount: 500 }),
    ]);
    expect(result.unmatched.map((row) => row.cell)).toEqual([
      "cc2pay/CC2PAY Auto/9779304378",
      "BBL/อรุณ/9779304378",
    ]);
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
  it("uses fill date instead of transfer date, including the entire selected calendar day", () => {
    expect(aggregate(filterDeposits(payload, "2026-10-16"), accounts).totals[0]?.amount).toBe(150);
    expect(filterDeposits(payload, "2026-10-16").depositFilter).toEqual({ version: 1, day: "2026-10-16", included: 2, excluded: 1 });
  });
  it("counts only completed top-ups when status exists", () => {
    const rows = payload.rows.slice(1).map((r, i) => r.map((v, c) => c === 2 && i === 1 ? "รอดำเนินการ" : v));
    expect(aggregate(filterDeposits({ ...payload, rows }, "2026-10-16"), accounts).totals[0]?.amount).toBe(100);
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
    expect(result.rows).toEqual([["to:kbank 2211233640/สุกัญญา", "150", "2"]]);
    expect(aggregate(filterDeposits(result, "2026-10-16"), accounts).totals[0]?.amount).toBe(150);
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

describe("withdrawal bookmarklet capture date", () => {
  it.each([
    [["2026-10-16", "2026-10-16"], "2026-10-16"],
    [["2026-10-16", "2026-10-17"], undefined],
  ] as const)("only marks a single-day report for auto-save (%j)", (days, expected) => {
    const headers = ["Datetime", "โอนจากธนาคาร", "ยอดโอนได้"];
    const rows = days.map((day) => [day + " 10:00:00", "BBL/Example/1234567890", "200"]);
    const table = {
      rows,
      querySelectorAll: (selector: string) => selector === "thead th"
        ? headers.map((innerText) => ({ innerText }))
        : rows.map((row) => ({ cells: row.map((innerText) => ({ innerText })) })),
    };
    const document = { title: "รายการถอน", querySelectorAll: () => [table], querySelector: () => null };
    let copied = "";
    const run = new Function("document", "window", "navigator", "alert", WB.replace(/^javascript:/, ""));
    run(document, { isSecureContext: true }, { clipboard: { writeText: (value: string) => {
      copied = value;
      return Promise.resolve();
    } } }, () => {});
    const result = JSON.parse(copied);
    expect(result.withdrawalDay).toBe(expected);
    expect(result.capturedAt).toBeGreaterThan(0);
  });
});
