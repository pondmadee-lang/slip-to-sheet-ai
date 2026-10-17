import { describe, expect, it, vi } from "vitest";
import { aggregate, BOOKMARKLET, BOOKMARKLETS, detectColumns, depositDateForTab, guessKind, readBookmarkletTable, type BoPayload } from "./backoffice";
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
  ["1", "ref", "2026-10-16 10:00:00", "user", "name", detail, account, amount, "99999", "2026-10-16 10:01:00", status, "admin"];

describe("Matching WingClub top-ups", () => {
  it("separates bank deposits from the six SOS entries in generated bookmarks", async () => {
    const payload = topup([topupRow("bank", "70"), ...["100.01", "140.01", "240", "100", "50", "50.01"].map((amount) => topupRow("SOS-add-credit", amount, "เติมเงินแล้ว", "")), topupRow("bonus-com sos", "500", "เติมเงินแล้ว", "")]);
    document.body.innerHTML = `<table><thead><tr>${payload.headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${payload.rows.map((r) => `<tr>${r.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("isSecureContext", true);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    vi.spyOn(window, "alert").mockImplementation(() => {});
    try {
      window.eval(BOOKMARKLETS.deposit.replace(/^javascript:/, ""));
      await Promise.resolve();
      const bank = JSON.parse(writeText.mock.calls[0]?.[0] ?? "null");
      expect(bank.importGroup).toBe("deposit");
      expect(bank.rows).toEqual([[to, "70", "1", "2026-10-16"]]);
      window.eval(BOOKMARKLETS.floating.replace(/^javascript:/, ""));
      await Promise.resolve();
      const sos = JSON.parse(writeText.mock.calls[1]?.[0] ?? "null");
      expect(sos.importGroup).toBe("floating");
      expect(sos.rows).toEqual([["ฝากลอย", "680.03", "6", "2026-10-16"]]);
    } finally { document.body.innerHTML = ""; vi.restoreAllMocks(); vi.unstubAllGlobals(); }
  });
  it("sums six SOS amounts as 680.03 apart from bank accounts and bonuses", () => {
    const result = aggregate(topup([topupRow("bank", "70"), ...["100.01", "140.01", "240.00", "100.00", "50.00", "50.01"].map((amount) => topupRow("sos", amount, "เติมเงินแล้ว", "")), topupRow("bonus-com sos", "500", "เติมเงินแล้ว", ""), topupRow("sos", "900", "ยกเลิก", "")]), accounts, undefined, "deposit", "16/10/69");
    expect(result.floating).toEqual({ amount: 680.03, count: 6 });
    expect(result.totals).toEqual([{ name: accounts[1]?.name, amount: 70, count: 1 }]);
  });
  it("keeps SOS on its fill day, never its transfer day", () => {
    const row = topupRow("sos", "680.03", "เติมเงินแล้ว", "");
    row[9] = "2026-10-17 05:00:00";
    expect(aggregate(topup([row]), accounts, undefined, "deposit", "16/10/69").floating.amount).toBe(0);
    expect(aggregate(topup([row]), accounts, undefined, "deposit", "17/10/69").floating.amount).toBe(680.03);
  });
  it("rejects v2 summaries that silently omitted SOS before replacing imported totals", () => {
    expect(() => aggregate({ title: "รายการเติมเงิน", headers: ["To", "ยอดเงิน", "n", "เวลาเติม"], rows: [[to, "70", "1", "2026-10-16"]], summed: true, depositFilterVersion: 2 }, accounts, undefined, "deposit", "16/10/69")).toThrow("บุ๊กมาร์กเก่า");
  });
  it("copies SOS-only deposits in the actual bookmarklet with dates and no bonuses", async () => {
    const payload = topup([...["100.01", "140.01", "240", "100", "50", "50.01"].map((amount) => topupRow("sos", amount, "เติมเงินแล้ว", "")), topupRow("bonus-com", "500", "เติมเงินแล้ว", "")]);
    document.body.innerHTML = `<table><thead><tr>${payload.headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${payload.rows.map((r) => `<tr>${r.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("isSecureContext", true);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    vi.spyOn(window, "alert").mockImplementation(() => {});
    try {
      window.eval(BOOKMARKLET.replace(/^javascript:/, ""));
      await Promise.resolve();
      expect(writeText).toHaveBeenCalledTimes(1);
      const copied = JSON.parse(writeText.mock.calls[0]?.[0] ?? "null");
      expect(copied.rows).toEqual([["ฝากลอย", "680.03", "6", "2026-10-16"]]);
      const result = aggregate(copied, accounts, undefined, "deposit", "16/10/69");
      expect(result.floating).toEqual({ amount: 680.03, count: 6 });
      expect(result.totals).toEqual([]);
    } finally { document.body.innerHTML = ""; vi.restoreAllMocks(); vi.unstubAllGlobals(); }
  });
  it("uses fill date rather than transfer date for the 1000 baht crossing midnight", () => {
    const late = topupRow("direct", "1000");
    late[2] = "2026-10-16 20:10:00";
    late[9] = "2026-10-17 05:07:44";
    const data = topup([topupRow("auto-s", "70"), late]);
    const day16 = aggregate(data, accounts, undefined, "deposit", "16/10/69");
    expect(day16.totals[0]?.amount).toBe(70);
    expect(day16.otherDates).toEqual({ amount: 1000, count: 1 });
    expect(aggregate(data, accounts, undefined, "deposit", "17/10/69").totals[0]?.amount).toBe(1000);
  });
  it("maps Buddhist daily tab dates including legacy names", () => {
    expect(depositDateForTab("16/10/69")).toBe("2026-10-16");
    expect(depositDateForTab("171069")).toBe("2026-10-17");
  });
  it("rejects summaries from before fill dates were retained", () => {
    expect(() => aggregate({ title: "รายการเติมเงิน", headers: ["To", "ยอดเงิน", "n"], rows: [[to, "1000", "1"]], summed: true, depositFilterVersion: 1 }, accounts, undefined, "deposit", "16/10/69")).toThrow("บุ๊กมาร์กเก่า");
  });
  it("blocks daily saving when a fill timestamp is missing or invalid", () => {
    for (const time of ["", "10:01", "0000-00-00 00:00:00", "2026-02-30 10:00:00"]) {
      const row = topupRow("bank", "1000");
      row[9] = time;
      expect(() => aggregate(topup([row]), accounts, undefined, "deposit", "16/10/69")).toThrow("เวลาเติม");
    }
  });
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
    const p = topup([topupRow("bank", "70"), topupRow("bank", "500", "รอดำเนินการ"), topupRow("bank", "600", "ยกเลิก"), topupRow("bank", "700", "")]);
    expect(aggregate(p, accounts).totals[0]?.amount).toBe(70);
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
    const late = topupRow("direct", "1000");
    late[9] = "2026-10-17 05:07:44";
    p.rows.push(late);
    document.body.innerHTML = `<table><thead><tr><th colspan="12"><select><option>ทุกบัญชี</option></select></th></tr><tr>${p.headers.map((h) => `<th>${h}<span>▼</span></th>`).join("")}</tr><tr><th colspan="12">ค้นหา</th></tr></thead><tbody>${p.rows.map((r) => `<tr>${r.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("isSecureContext", true);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    vi.spyOn(window, "alert").mockImplementation(() => {});
    try {
      window.eval(BOOKMARKLET.replace(/^javascript:/, ""));
      await Promise.resolve();
      expect(writeText).toHaveBeenCalledTimes(1);
      const copied = JSON.parse(writeText.mock.calls[0]?.[0] ?? "null") as BoPayload;
      expect(copied.depositFilterVersion).toBe(3);
      expect(aggregate(copied, accounts, undefined, "deposit", "16/10/69").totals).toEqual([{ name: accounts[1]?.name, amount: 150, count: 2 }]);
      expect(aggregate(copied, accounts, undefined, "deposit", "17/10/69").totals).toEqual([{ name: accounts[1]?.name, amount: 1000, count: 1 }]);
    } finally {
      document.body.innerHTML = "";
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });
});

describe("DataTables column alignment", () => {
  it("aligns phantom blank headers while preserving fill dates and excluding bonuses", async () => {
    const late = topupRow("bank", "1000");
    late[9] = "2026-10-17 05:07:44";
    const payload = topup([topupRow("bank", "70"), late, topupRow("bonus-com", "5.66")]);
    const headers = [...payload.headers];
    headers.splice(7, 0, "");
    headers.push("");
    document.body.innerHTML = `<table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${payload.rows.map((r) => `<tr>${r.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("isSecureContext", true);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    vi.spyOn(window, "alert").mockImplementation(() => {});
    try {
      expect(readBookmarkletTable().headers).toEqual(payload.headers);
      window.eval(BOOKMARKLETS.deposit.replace(/^javascript:/, ""));
      await Promise.resolve();
      const copied = JSON.parse(writeText.mock.calls[0]?.[0] ?? "null");
      expect(aggregate(copied, accounts, undefined, "deposit", "16/10/69").totals[0]?.amount).toBe(70);
      expect(aggregate(copied, accounts, undefined, "deposit", "17/10/69").totals[0]?.amount).toBe(1000);
    } finally { document.body.innerHTML = ""; vi.restoreAllMocks(); vi.unstubAllGlobals(); }
  });
  it("preserves real blank columns without shifting money or dates", () => {
    const payload = topup([topupRow("bank", "1000")]);
    payload.headers.splice(7, 0, "");
    payload.rows[0]?.splice(7, 0, "not an amount");
    document.body.innerHTML = `<table><thead><tr>${payload.headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody>${payload.rows.map((r) => `<tr>${r.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    try {
      const extracted = readBookmarkletTable();
      expect(extracted.headers).toEqual(payload.headers);
      expect(aggregate({ ...extracted, title: "รายการเติมเงิน" }, accounts, undefined, "deposit", "16/10/69").totals[0]?.amount).toBe(1000);
    } finally { document.body.innerHTML = ""; }
  });
  it("rejects ambiguous header mismatches instead of guessing", () => {
    document.body.innerHTML = `<table><thead><tr><th>To</th><th></th><th>ยอดเงิน</th><th>เวลาเติม</th></tr></thead><tbody><tr><td>${to}</td><td>1000</td></tr></tbody></table>`;
    try { expect(() => readBookmarkletTable()).toThrow("จำนวนหัวตาราง"); }
    finally { document.body.innerHTML = ""; }
  });
  it("reads hidden and deferred cells with their original headers, keeping 1000 on the fill day", async () => {
    const late = topupRow("direct", "1000");
    late[9] = "2026-10-17 05:07:44";
    const payload = topup([topupRow("auto-s", "70"), late, topupRow("bonus-com", "500")]);
    document.body.innerHTML = `<table><thead><tr>${payload.headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody><tr><td>70</td></tr></tbody></table>`;
    const api = {
      columns: () => ({ header: () => ({ toArray: () => [...document.querySelectorAll("th")] }) }),
      rows: () => ({ indexes: () => ({ toArray: () => [0, 1, 2] }) }),
      cell: (row: number, column: number) => ({ render: () => `<span>${payload.rows[row]?.[column] ?? ""}</span>` }),
    };
    const jq = Object.assign(() => ({ DataTable: () => api }), { fn: { dataTable: { isDataTable: () => true } } });
    vi.stubGlobal("jQuery", jq);
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("isSecureContext", true);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    vi.spyOn(window, "alert").mockImplementation(() => {});
    try {
      expect(readBookmarkletTable().rows).toEqual(payload.rows);
      window.eval(BOOKMARKLET.replace(/^javascript:/, ""));
      await Promise.resolve();
      expect(writeText).toHaveBeenCalledTimes(1);
      const copied = JSON.parse(writeText.mock.calls[0]?.[0] ?? "null") as BoPayload;
      expect(aggregate(copied, accounts, undefined, "deposit", "16/10/69").totals[0]?.amount).toBe(70);
      expect(aggregate(copied, accounts, undefined, "deposit", "17/10/69").totals[0]?.amount).toBe(1000);
    } finally {
      document.body.innerHTML = "";
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });
  it("does not copy a zero-account result when nonempty rows cannot be read", async () => {
    document.body.innerHTML = `<table><thead><tr><th>To</th><th>ยอดเงิน</th><th>เวลาเติม</th></tr></thead><tbody><tr><td>unreadable</td><td>70</td><td>2026-10-16</td></tr></tbody></table>`;
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("isSecureContext", true);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    vi.spyOn(window, "alert").mockImplementation(() => {});
    try {
      window.eval(BOOKMARKLET.replace(/^javascript:/, ""));
      await Promise.resolve();
      expect(writeText).not.toHaveBeenCalled();
    } finally {
      document.body.innerHTML = "";
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });
});

import { aggregate as agg2, BOOKMARKLET as BM } from "./backoffice";
describe("credit cut withdrawals", () => {
  const accounts = [{ name: "อัครพล BBL 0988423331", bank: "BBL", number: "0988423331" }] as any;
  const headers = ["Datetime", "ยอดถอน", "โอนจากธนาคาร", "ยอดโอนได้"];
  it("executes the standalone withdrawal bookmarklet without app-scoped identifiers", async () => {
    document.title = "รายการถอน";
    document.body.innerHTML = `<table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join("")}</tr></thead><tbody><tr><td>2026-10-16</td><td>200</td><td>BBL/อัครพล/0988423331</td><td>200</td></tr><tr><td>2026-10-16</td><td>640</td><td>-</td><td>0</td></tr></tbody></table>`;
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("isSecureContext", true);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    vi.spyOn(window, "alert").mockImplementation(() => {});
    try {
      window.eval(BM.replace(/^javascript:/, ""));
      await Promise.resolve();
      expect(writeText).toHaveBeenCalledTimes(1);
      const copied = JSON.parse(writeText.mock.calls[0]?.[0] ?? "null");
      const result = agg2(copied, accounts, undefined, "withdraw");
      expect(result.totals[0]?.amount).toBe(200);
      expect(result.creditCut).toEqual({ amount: 640, count: 1 });
    } finally {
      document.title = "";
      document.body.innerHTML = "";
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  });
  it("sums rows without an account from ยอดถอน, apart from accounts", () => {
    const r = agg2({ title: "รายการถอน", headers, rows: [["t", "200.00", "BBL/อัครพล (2)/0988423331", "200.00"], ["t", "1,500.00", "", "0"], ["t", "300.00", "-", ""]] }, accounts, undefined, "withdraw");
    expect(r.creditCut).toEqual({ amount: 1800, count: 2 });
    expect(r.totals).toEqual([{ name: "อัครพล BBL 0988423331", amount: 200, count: 1 }]);
    expect(r.unmatched).toEqual([]);
  });
  it("reads the bookmarklet's summed ตัดเครดิต row", () => {
    const r = agg2({ title: "รายการถอน", headers: ["โอนจากธนาคาร", "ยอดโอนได้", "n"], rows: [["ตัดเครดิต", "1800", "2"]], summed: true }, accounts, undefined, "withdraw");
    expect(r.creditCut).toEqual({ amount: 1800, count: 2 });
  });
  it("deposits never produce credit cuts", () => {
    const r = agg2({ title: "รายการเติมเงิน", headers: ["To", "ยอดเงิน"], rows: [["", "50"]] }, accounts, undefined, "deposit");
    expect(r.creditCut.count).toBe(0);
    expect(BM).toContain("ตัดเครดิต");
  });
});
