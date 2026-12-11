import { transactionRef, transactionRowSnapshot } from "./transaction-snapshot";
import { z } from "zod";
// Server-only sheet maintenance: account add/edit/delete, monthly summary, formula error scan/fix.
import * as s from "./sheets.server";
import { normalizeBank, slipKeyFor, tabNameFor } from "./ledger";
import { fullMonth, type MonthTx, type DepWdRow } from "./monthly";
import { findFormulaErrors, type FormulaIssue } from "./formulas";
import { accountAppendRow, accountDailyTabs } from "./account-sync";
import { closedDailySummary, closedOnDay, isClosedAccount } from "./closed-accounts";
import { readClosedRegistry } from "./closed-accounts.server";

const MASTER = "ต้นฉบับ";
const MAP_TAB = "Slip Account Mapping";
// Columns U..AH: row 2 holds array formulas; these columns are typed by hand per account row.
const MANUAL = ["U", "W", "Y", "AD", "AE", "AG"] as const;
const LAST = 534;

async function targetTabs() {
  const tabs = (await s.listTabs()).map((t) => t.title);
  const today = tabNameFor();
  return [MASTER, ...(tabs.includes(today) ? [today] : [])];
}

async function batchWrite(data: { range: string; values: (string | number)[][] }[]) {
  if (!data.length) return;
  await s.sheetsFetch(`/values:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }),
  });
}
const a1 = (tab: string, r: string) => `'${tab.replace(/'/g, "''")}'!${r}`;

async function readU(tab: string) {
  const [rows = []] = await s.batchGet([s.rng(tab, `U2:U${LAST}`)]);
  return rows.map((r) => (r[0] ?? "").trim());
}

export async function addAccount(i: { person: string; bank: string; number: string; code?: string | undefined }) {
  return s.serialize(async () => {
  const bank = normalizeBank(i.bank);
  const num = i.number.replace(/\D/g, "");
  const name = [i.person.trim(), bank, num].filter(Boolean).join(" ");
  if (isClosedAccount(name, bank, closedOnDay(await readClosedRegistry(true), tabNameFor()))) throw new Error("บัญชีนี้ปิดใช้งานแล้ว กรุณาตรวจทะเบียนบัญชีปิดใช้งาน");
  const result = await syncAccountToDailyTabs(name);
  const [map = []] = await s.batchGet([s.rng(MAP_TAB, "A2:G500")], true);
  const code = i.code || (num ? slipKeyFor(bank, num) : "");
  if (!map.some((r) => (r[1] ?? "").trim() === name)) {
    await s.claimRow({
      tab: MAP_TAB, start: accountAppendRow(map), cols: "A#:G#",
      used: (r) => r.some((v) => String(v).trim() !== ""),
      mine: (r) => r[1] === name && r[0] === code,
      write: async (row) => {
        if (row > 500) throw new Error("รายการจับคู่บัญชีเต็มแล้ว");
        await batchWrite([{ range: a1(MAP_TAB, `A${row}:G${row}`), values: [[code, name, bank, num, "", "", String(result.row)]] }]);
      },
    });
  }
  return { name, ...result };
  });
}

/** Idempotent repair also used by account creation; only writes missing U cells. */
export async function syncAccountToDailyTabs(name: string) {
  const all = await s.listTabs();
  const titles = [MASTER, ...accountDailyTabs(all.map((t) => t.title))];
  const grids = await s.batchGet(titles.map((t) => s.rng(t, `U2:AH${LAST}`)), true);
  let masterRow = 0;
  const added: string[] = [];
  for (const [i, tab] of titles.entries()) {
    const grid = grids[i] ?? [];
    const existing = grid.findIndex((r) => (r[0] ?? "").trim() === name);
    let row = existing + 2;
    if (existing < 0) {
      row = await s.claimRow({
        tab, start: accountAppendRow(grid), cols: "U#:U#",
        used: (r) => Boolean((r[0] ?? "").trim()), mine: (r) => r[0] === name,
        write: async (r) => {
          if (r > LAST) throw new Error(`รายการบัญชีเต็มแล้วในแท็บ ${tab}`);
          await batchWrite([{ range: a1(tab, `U${r}`), values: [[name]] }]);
        },
      });
      added.push(tab);
    }
    if (tab === MASTER) masterRow = row;
  }
  // Do not rewrite historical dropdowns. Each current tab owns its day-aware list.
  const optionTabs = all.filter(t => t.title === MASTER || t.title === tabNameFor());
  await (await import("./active-account-options.server")).installActiveOptions(optionTabs);
  const checks = await s.batchGet(titles.map((t) => s.rng(t, `U2:U${LAST}`)), true);
  for (const [i, tab] of titles.entries()) {
    if ((checks[i] ?? []).filter((r) => r[0] === name).length !== 1) throw new Error(`ตรวจสอบบัญชีหลังบันทึกไม่สำเร็จในแท็บ ${tab}`);
  }
  return { row: masterRow, tabs: titles, added };
}

/** Shift hand-typed U-row cells so formulas in row 2 stay intact. */
async function rewriteManual(tab: string, edit: (rows: string[][]) => string[][]) {
  const ranges = MANUAL.map((c) => s.rng(tab, `${c}2:${c}${LAST}`));
  const qs = ranges.map((r) => `ranges=${r}`).join("&");
  const d = await s.sheetsFetch<any>(`/values:batchGet?${qs}&valueRenderOption=FORMULA`);
  const cols: string[][] = (d.valueRanges ?? []).map((v: any) => (v.values ?? []).map((r: any[]) => String(r[0] ?? "")));
  const n = Math.max(...cols.map((c) => c.length));
  const rows = Array.from({ length: n }, (_, r) => cols.map((c) => c[r] ?? ""));
  const next = edit(rows);
  while (next.length < n) next.push(MANUAL.map(() => ""));
  await batchWrite(MANUAL.map((c, ci) => ({ range: a1(tab, `${c}2:${c}${n + 1}`), values: next.map((r) => [r[ci] ?? ""]) })));
}

export async function deleteAccount(name: string) {
  for (const tab of await targetTabs()) {
    await rewriteManual(tab, (rows) => rows.filter((r) => r[0]?.trim() !== name));
  }
  const [map = []] = await s.batchGet([s.rng(MAP_TAB, "A2:B600")]);
  const idx = map.findIndex((r) => (r[1] ?? "").trim() === name);
  if (idx >= 0) await batchWrite([{ range: a1(MAP_TAB, `A${idx + 2}:G${idx + 2}`), values: [["", "", "", "", "", "", ""]] }]);
  return { ok: true };
}

export async function renameAccount(oldName: string, i: { person: string; bank: string; number: string }) {
  const bank = normalizeBank(i.bank);
  const num = i.number.replace(/\D/g, "");
  const name = [i.person.trim(), bank, num].filter(Boolean).join(" ");
  const writes: { range: string; values: string[][] }[] = [];
  for (const tab of await targetTabs()) {
    const u = await readU(tab);
    const idx = u.indexOf(oldName);
    if (idx >= 0) writes.push({ range: a1(tab, `U${idx + 2}`), values: [[name]] });
  }
  const [map = []] = await s.batchGet([s.rng(MAP_TAB, "A2:B600")]);
  const mi = map.findIndex((r) => (r[1] ?? "").trim() === oldName);
  if (mi >= 0) {
    const code = num ? slipKeyFor(bank, num) : "";
    writes.push({ range: a1(MAP_TAB, `A${mi + 2}:D${mi + 2}`), values: [[code, name, bank, num]] });
  }
  await batchWrite(writes);
  return { name };
}

import { dg, isDailyTab as isDateTab } from "./ledger";

export async function monthly(month: string) {
  const tabs = (await s.listTabs()).map((t) => t.title).filter(isDateTab);
  const months = [...new Set(tabs.map((t) => dg(t).slice(2)))].sort((a, b) => Number(b.slice(2) + b.slice(0, 2)) - Number(a.slice(2) + a.slice(0, 2)));
  const pick = month || months[0] || "";
  const days = tabs.filter((t) => dg(t).slice(2) === pick).sort((a, b) => dg(a).localeCompare(dg(b)));
  const n = days.length;
  const data = n ? await s.batchGet([...days.map((t) => s.rng(t, "A2:L800")), ...days.map((t) => s.rng(t, `U2:AE${LAST}`)), ...days.map((t) => s.rng(t, `Q2:S${LAST}`))]) : [];
  const { summaryExtras } = await import("./summary-extras");
  const stored = await (await import("./summary-extras.server")).readSummaryExtras();
  const extras = days.map((day, di) => summaryExtras(day, stored, data[2 * n + di] ?? []));
  const floating = days.map((day, di) => ({ day, ...extras[di]?.floating ?? { total: 0, count: 0 } }));
  const creditCut = days.map((day, di) => ({ day, ...extras[di]?.creditCut ?? { total: 0, count: 0 } }));
  const dw: DepWdRow[] = [];
  days.forEach((day, di) => { for (const r of data[n + di] ?? []) dw.push({ day, name: r[0] ?? "", deposit: r[9] ?? "", withdraw: r[10] ?? "", pending: r[8] ?? "" }); });
  const txs: MonthTx[] = [];
  days.forEach((day, di) => {
    for (const r of data[di] ?? []) txs.push({ day, from: r[3] ?? "", fromType: r[4] ?? "", out: r[6] ?? "", to: r[7] ?? "", toType: r[8] ?? "", in: r[9] ?? "", fee: r[10] ?? "", status: r[11] ?? "" });
  });
  return { month: pick, months, floating, creditCut, ...fullMonth(txs, dw, days) };
}

export async function scanFormulas(): Promise<{ tabs: string[]; issues: FormulaIssue[] }> {
  const all = (await s.listTabs()).map((t) => t.title);
  const m = dg(tabNameFor()).slice(2);
  const tabs = [MASTER, ...all.filter((t) => isDateTab(t) && dg(t).slice(2) === m)];
  const ranges = tabs.map((t) => s.rng(t, "A1:AH600"));
  const qs = ranges.map((r) => `ranges=${r}`).join("&");
  const [f, v] = await Promise.all([
    s.sheetsFetch<any>(`/values:batchGet?${qs}&valueRenderOption=FORMULA`),
    s.sheetsFetch<any>(`/values:batchGet?${qs}`),
  ]);
  const grid = (d: any, i: number): string[][] => (d.valueRanges?.[i]?.values ?? []).map((r: any[]) => r.map((x) => String(x ?? "")));
  const master = grid(f, 0);
  const issues = tabs.flatMap((tab, i) => findFormulaErrors(tab, grid(f, i), grid(v, i), i === 0 ? null : master));
  return { tabs, issues };
}

export async function fixFormulas(fixes: { tab: string; cell: string; formula: string }[], clears: { tab: string; cell: string }[] = []) {
  await batchWrite(fixes.map((x) => ({ range: a1(x.tab, x.cell), values: [[x.formula]] })));
  // Writing "" leaves an empty-string value that still blocks a spill; batchClear truly empties cells.
  if (clears.length)
    await s.sheetsFetch(`/values:batchClear`, { method: "POST", body: JSON.stringify({ ranges: clears.map((x) => a1(x.tab, x.cell)) }) });
  return { fixed: fixes.length + clears.length };
}

// ---- Guarded transaction mutations ----------------------------------------
// Queue covers this instance only. Google Sheets has no compare-and-swap here;
// another instance or direct editor can still race between the read and write.
async function checkedTransaction(tab: string, row: number, expect: string) {
  z.object(transactionRef).parse({ tab, row, expect });
  const [rows = []] = await s.batchGet([s.rng(tab, `A${row}:L${row}`)], true);
  const current = rows[0] ?? [];
  // F is not represented in the transaction editor; never erase unreviewed data.
  if (String(current[5] ?? "").trim()) throw new Error("พบข้อมูลเพิ่มเติมในคอลัมน์ F กรุณาตรวจชีตก่อนแก้ไข/ลบ");
  if (!current.some(Boolean) || transactionRowSnapshot(current) !== expect)
    throw new Error("ข้อมูลแถวนี้ถูกเปลี่ยนไปแล้ว — กรุณาโหลดหน้าใหม่ก่อนแก้ไข/ลบ");
  return current;
}

export async function updateTx(i: { row: number; tab: string; expect: string; kind: "transfer" | "withdraw"; from: string; to?: string | undefined; amount: number; fee?: number | undefined; time: string; author: string }) {
  return s.serialize(async () => {
    const cur = await checkedTransaction(i.tab, i.row, i.expect);
    const note = cur[2] ?? "";
    const time = /^\d{2}:\d{2}$/.test(i.time) ? i.time : (cur[1] ?? "");
    const fee = i.fee ? -Math.abs(i.fee) : "-";
    const values = i.kind === "withdraw"
      ? [i.author, time, note, i.from, "กดเงิน", "", -i.amount, "", "", "", fee, "สำเร็จ"]
      : [i.author, time, note, i.from, "ย้ายเงิน", "", -i.amount, i.to ?? "", "รับเงิน", "", fee, "สำเร็จ"];
    await s.writeRow(i.tab, i.row, values);
    return { tab: i.tab, row: i.row };
  });
}

/** Clear only the selected transaction. Gaps are skipped by readers; never shift
 * other operators' rows or touch J / account formulas / pending columns. */
export async function deleteTx(row: number, tab: string, expect: string) {
  return s.serialize(async () => {
    await checkedTransaction(tab, row, expect);
    await s.sheetsFetch(`/values:batchClear`, { method: "POST", body: JSON.stringify({
      ranges: [a1(tab, `A${row}:I${row}`), a1(tab, `K${row}:L${row}`)],
    }) });
    return { tab, row };
  });
}

/** Copy previous day's net (AF) into today's opening balance (W), matched by account name. */
export async function carryForward(view?: string) {
  const { previousDailyTab } = await import("./ledger");
  const tabs = (await s.listTabs()).map((t) => t.title);
  const today = view && isDateTab(view) ? view : tabNameFor();
  if (!tabs.includes(today)) throw new Error(`ยังไม่มีแท็บ ${today}`);
  const prev = previousDailyTab(tabs, today);
  if (!prev) throw new Error("ไม่พบแท็บวันก่อนหน้า");
  const [p = [], t = []] = await s.batchGet([s.rng(prev, `U2:AF${LAST}`), s.rng(today, `U2:U${LAST}`)]);
  const net = new Map<string, string>();
  for (const r of p) if ((r[0] ?? "").trim()) net.set(String(r[0]).trim(), String(r[11] ?? "").replace(/,/g, ""));
  let matched = 0;
  const missing: string[] = [];
  // Names absent from the previous tab (renamed or restored today) keep their typed W; only known names are written.
  const data: { range: string; values: string[][] }[] = [];
  t.forEach((r, i) => {
    const n = (r[0] ?? "").trim();
    if (!n) return;
    const v = net.get(n);
    if (v === undefined) { missing.push(n); return; }
    if (v === "") missing.push(n); else matched++;
    const last = data[data.length - 1];
    const row = i + 2;
    if (last && last.range === a1(today, `W${row - last.values.length}:W${row - 1}`) ) {
      last.range = a1(today, `W${row - last.values.length}:W${row}`);
      last.values.push([v]);
    } else data.push({ range: a1(today, `W${row}:W${row}`), values: [[v]] });
  });
  await batchWrite(data);
  return { from: prev, to: today, matched, missing };
}

/** Clear the opening balance (W) of a daily tab. */
export async function clearCarry(view?: string) {
  const tab = view && isDateTab(view) ? view : tabNameFor();
  await s.sheetsFetch(`/values:batchClear`, { method: "POST", body: JSON.stringify({ ranges: [a1(tab, `W2:W${LAST}`)] }) });
  return { tab };
}

/** Write per-account totals into today's AD (deposits, +) or AE (withdrawals, −); replaces the whole column. */
export async function writeDepWd(kind: "deposit" | "withdraw", totals: { name: string; amount: number }[], tab?: string, matchedOnly = false) {
  const today = tab && isDateTab(tab) ? tab : tabNameFor();
  const tabs = (await s.listTabs()).map((t) => t.title);
  if (!tabs.includes(today)) throw new Error(`ยังไม่มีแท็บ ${today}`);
  const col = kind === "deposit" ? "AD" : "AE";
  const sign = kind === "deposit" ? 1 : -1;
  const by = new Map(totals.map((t) => [t.name, t.amount]));
  const u = await readU(today);
  let written = 0;
  const values = u.map((n) => { const v = by.get(n); if (v === undefined) return [""]; written++; return [sign * v]; });
  const writes = matchedOnly
    ? values.flatMap((value, index) => value[0] === "" ? [] : [{ range: a1(today, `${col}${index + 2}`), values: [value] }])
    : values.length ? [{ range: a1(today, `${col}2:${col}${values.length + 1}`), values }] : [];
  if (writes.length) await batchWrite(writes);
  return { tab: today, col, written, missing: totals.filter((t) => !u.includes(t.name)).map((t) => t.name) };
}

const sheetNameTaken = (error: unknown) => /already exists/i.test(error instanceof Error ? error.message : String(error));

/** Create the next daily tab (after the latest existing one) from the ต้นฉบับ template.
 * No closing step is required. Opening balances stay empty; carry-forward fills column W later.
 * A second press, including one that loses a create race, leaves the existing tab and its W column alone. */
export async function addNextDay() {
  return s.serialize(async () => {
    const { nextDailyTab } = await import("./ledger");
    const tabs = (await s.listTabs()).map((t) => t.title);
    const name = nextDailyTab(tabs, tabNameFor());
    let created = false;
    try {
      created = await s.ensureTab(name);
    } catch (error) {
      const exists = (await s.listTabs()).some((t) => t.title === name);
      if (!(exists && sheetNameTaken(error))) throw error;
      return { name, created: false };
    }
    if (created)
      await s.sheetsFetch(`/values:batchClear`, { method: "POST", body: JSON.stringify({ ranges: [a1(name, `W2:W${LAST}`)] }) });
    return { name, created };
  });
}

/** Display exactly the daily sheet's calculated U:AF values. */
export async function daySummary(tab: string) {
  const { sheetDaily } = await import("./daily-review");
  const tabs = (await s.listTabs()).map((t) => t.title).filter(isDateTab).sort((a, b) => { const k = (x: string) => dg(x).slice(4) + dg(x).slice(2, 4) + dg(x).slice(0, 2); return k(b).localeCompare(k(a)); });
  const pick = tab || tabs[0] || "";
  if (!tabs.includes(pick)) return { tab: pick, tabs, floating: { total: 0, count: 0 }, creditCut: { total: 0, count: 0 }, ...sheetDaily([]), ...closedDailySummary([], [], [], pick) };
  const [grid = [], ns = []] = await s.batchGet([s.rng(pick, `U1:AF${LAST}`), s.rng(pick, `Q2:S${LAST}`)]);
  const { summaryExtras } = await import("./summary-extras");
  const stored = await (await import("./summary-extras.server")).readSummaryExtras();
  const daily = sheetDaily(grid);
  return { tab: pick, tabs, ...summaryExtras(pick, stored, ns), ...daily, ...closedDailySummary(daily.headers, daily.rows, await readClosedRegistry(), pick) };
}

/** Clear a daily tab's hand-typed deposit (AD) and/or withdrawal (AE) column. */
export async function clearDepWd(kind: "deposit" | "withdraw" | "both", tab: string) {
  if (!isDateTab(tab)) throw new Error("แท็บไม่ถูกต้อง");
  const cols = kind === "both" ? ["AD", "AE"] : [kind === "deposit" ? "AD" : "AE"];
  await s.sheetsFetch(`/values:batchClear`, { method: "POST", body: JSON.stringify({ ranges: cols.map((c) => a1(tab, `${c}2:${c}${LAST}`)) }) });
  return { tab, cols };
}

