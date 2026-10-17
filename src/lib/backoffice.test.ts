import { describe, expect, it, vi } from "vitest";
import { aggregate, BOOKMARKLET, detectColumns, guessKind, readTableData, readTableRows, type BoPayload } from "./backoffice";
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

const topup = (rows: string[][]): BoPayload => ({
  title: "Matching WingClub รายการเติมเงิน",
  headers: ["ID", "Refer", "เวลาโอน", "Username", "ชื่อ-นามสกุล", "รายละเอียด", "To", "ยอดเงิน", "Credit", "เวลาเติม", "สถานะ", "แอดมิน"],
  rows,
});
const to = "to:kbank 2211233640/สุกัญญา (5)";
const topupRow = (detail: string, amount: string, status = "เติมเงินแล้ว", account = to) =>
  ["1", "ref", "10:00", "user", "name", detail, account, amount, "99999", "10:01", status, "admin"];

describe("Matching WingClub top-ups", () => {
  it("uses To and ยอดเงิน, not Credit", () => {
    const p = topup([topupRow("bank", "1,000.00")]);
    expect(detectColumns(p)).toEqual({ accCol: 6, amtCol: 7 });
    expect(aggregate(p, accounts).totals).toEqual([{ name: accounts[1]?.name, amount: 1000, count: 1 }]);
  });
  it("excludes all bonus labels even with a bank account", () => {
    const p = topup([topupRow("bank", "49.29"), ...["bonus-com", "BONUS", "โบนัส"].map((d) => topupRow(d, "500"))]);
    expect(aggregate(p, accounts).totals[0]?.amount).toBe(49.29);
  });
  it("accepts only เติมเงินแล้ว when status exists", () => {
    const p = topup([topupRow("bank", "70"), topupRow("bank", "500", "รอดำเนินการ"), topupRow("bank", "600", "ยกเลิก"), topupRow("bank", "700", ""), topupRow("bank", "800", "unknown")]);
    expect(aggregate(p, accounts).totals[0]?.amount).toBe(70);
  });
  it("accepts decorated completed status while rejecting negative completed labels", () => {
    const p = topup([topupRow("bank", "70", "✓ เติมเงิน\u200bแล้ว "), topupRow("bank", "500", "ยังไม่เติมเงินแล้ว"), topupRow("bank", "600", "ยกเลิก เติมเงินแล้ว")]);
    expect(aggregate(p, accounts).totals).toEqual([{ name: accounts[1]?.name, amount: 70, count: 1 }]);
  });
  it("accepts เติมเงินแล้ว typed with two เ and rejects pending/sos states", () => {
    const p = topup([topupRow("bank", "70", "เติมเงินเเล้ว"), topupRow("bank", "500", "รอทำรายการ"), topupRow("bank", "600", "sos")]);
    expect(aggregate(p, accounts).totals).toEqual([{ name: accounts[1]?.name, amount: 70, count: 1 }]);
  });
  it("does not include entries without a destination bank account", () => {
    expect(aggregate(topup([topupRow("bank", "100"), topupRow("bank", "500", "เติมเงินแล้ว", "")]), accounts).totals[0]?.amount).toBe(100);
  });
  it("detects To even after fifty bonus-only rows", () => {
    const p = topup([...Array.from({ length: 60 }, () => topupRow("bonus-com", "5", "เติมเงินแล้ว", "")), topupRow("bank", "100")]);
    expect(aggregate(p, accounts).totals[0]?.amount).toBe(100);
  });
  it("refuses old deposit summaries that cannot be filtered again", () => {
    expect(() => aggregate({ title: "รายการเติมเงิน", headers: ["To", "ยอดเงิน", "n"], rows: [[to, "999", "2"]], summed: true }, accounts)).toThrow("บุ๊กมาร์กเก่า");
  });
  it("preserves withdrawal aggregation regardless of deposit status or bonus labels", () => {
    const p = { title: "รายการถอน", headers: ["โอนจากธนาคาร", "ยอดโอนได้", "รายละเอียด", "สถานะ"], rows: [["BBL/อัครพล/0988423331", "200", "bonus", "สำเร็จ"]] };
    expect(aggregate(p, accounts).totals[0]?.amount).toBe(200);
  });
  it("runs the actual bookmarklet and imports its filtered summary", async () => {
    const p = topup([topupRow("bank", "49.29"), topupRow("bank", "100.71"), topupRow("bonus-com", "500"), topupRow("bank", "600", "ยกเลิก")]);
    document.body.innerHTML = `<table><thead><tr>${p.headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${p.rows.map((r) => `<tr>${r.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("isSecureContext", true);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    vi.spyOn(window, "alert").mockImplementation(() => {});
    const jq = Object.assign(() => ({ DataTable: () => ({ rows: () => ({ nodes: () => ({ toArray: () => [] }) }) }) }), { fn: { dataTable: { isDataTable: () => true } } });
    vi.stubGlobal("jQuery", jq);
    try {
      window.eval(BOOKMARKLET.replace(/^javascript:/, ""));
      await Promise.resolve();
      expect(writeText).toHaveBeenCalledTimes(1);
      const copied = JSON.parse(writeText.mock.calls[0]?.[0] ?? "null") as BoPayload;
      expect(copied.depositFilterVersion).toBe(1);
      expect(aggregate(copied, accounts).totals).toEqual([{ name: accounts[1]?.name, amount: 150, count: 2 }]);
    } finally {
      document.body.innerHTML = "";
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });
});

describe("bookmarklet table extraction", () => {
  it.each(["empty", "throws", "all pages", "deferred"])("handles DataTables %s without losing visible rows", (mode) => {
    document.body.innerHTML = '<table><thead><tr><th>To</th><th>ยอดเงิน</th></tr></thead><tbody><tr><td>bank</td><td>70</td></tr></tbody></table>';
    const table = document.querySelector("table");
    if (!table) throw new Error("Missing fixture table");
    const data = [["bank", "70"], ["<span>other</span>", "80"]];
    const jq = Object.assign(() => ({ DataTable: () => {
      if (mode === "throws") throw new Error("Unavailable API");
      return {
        rows: () => ({ indexes: () => ({ toArray: () => mode === "empty" ? [] : [0, 1] }) }),
        columns: () => ({ indexes: () => ({ toArray: () => [0, 1] }) }),
        column: (ci: number) => ({ header: () => table.tHead?.rows[0]?.cells[ci] }),
        cell: (ri: number, ci: number) => ({ render: () => data[ri]?.[ci] }),
      };
    } }), { fn: { dataTable: { isDataTable: () => true } } });
    vi.stubGlobal("jQuery", jq);
    try {
      expect(readTableRows(table)).toEqual(mode === "all pages" || mode === "deferred" ? [["bank", "70"], ["other", "80"]] : [["bank", "70"]]);
    } finally {
      document.body.innerHTML = "";
      vi.unstubAllGlobals();
    }
  });

  it.each([true, false])("keeps account/amount aligned with hidden columns (DataTables: %s)", async (useApi) => {
    const raw = topup([topupRow("bank", "49.29"), topupRow("bank", "100.71"), topupRow("bonus-com", "500"), topupRow("bank", "600", "ยกเลิก")]);
    // Two hidden columns, including one before To, must not shift the destination or amount.
    const headers = [...raw.headers.slice(0, 6), "", raw.headers[6] ?? "", "", ...raw.headers.slice(7)];
    const rows = raw.rows.map(r => [...r.slice(0, 6), "hidden", r[6] ?? "", "hidden", ...r.slice(7)]);
    const hidden = (i: number) => i === 6 || i === 8;
    document.body.innerHTML = `<table><thead><tr>${headers.map((h,i) => `<th${hidden(i) ? ' style="display:none"' : ''}>${h}</th>`).join("")}</tr></thead><tbody>${rows.slice(0, useApi ? 1 : rows.length).map(r => `<tr>${r.map((v,i) => hidden(i) ? "" : `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    const table = document.querySelector("table");
    if (!table) throw new Error("Missing fixture table");
    const jq = Object.assign(() => ({ DataTable: () => ({
      rows: () => ({ indexes: () => ({ toArray: () => rows.map((_,i) => i) }) }),
      columns: () => ({ indexes: () => ({ toArray: () => headers.map((_,i) => i) }) }),
      column: (ci: number) => ({ header: () => table.tHead?.rows[0]?.cells[ci] }),
      cell: (ri: number, ci: number) => ({ render: () => rows[ri]?.[ci] }),
    }) }), { fn: { dataTable: { isDataTable: () => useApi } } });
    vi.stubGlobal("jQuery", jq);
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("isSecureContext", true);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    vi.spyOn(window, "alert").mockImplementation(() => {});
    try {
      const extracted = readTableData(table);
      expect(aggregate({ title: raw.title, ...extracted }, accounts).totals).toEqual([{ name: accounts[1]?.name, amount: 150, count: 2 }]);
      window.eval(BOOKMARKLET.replace(/^javascript:/, ""));
      await Promise.resolve();
      expect(writeText).toHaveBeenCalledTimes(1);
      const copied = JSON.parse(writeText.mock.calls[0]?.[0] ?? "null") as BoPayload;
      expect(aggregate(copied, accounts).totals).toEqual([{ name: accounts[1]?.name, amount: 150, count: 2 }]);
    } finally {
      document.body.innerHTML = "";
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });
});
