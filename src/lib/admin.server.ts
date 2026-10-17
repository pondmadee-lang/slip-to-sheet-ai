// Server-only sheet maintenance: account add/edit/delete, monthly summary, formula error scan/fix.
import * as s from "./sheets.server";
import { normalizeBank, slipKeyFor, tabNameFor } from "./ledger";
import { fullMonth, type MonthTx, type DepWdRow } from "./monthly";
import { findFormulaErrors, type FormulaIssue } from "./formulas";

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
  const bank = normalizeBank(i.bank);
  const num = i.number.replace(/\D/g, "");
  const name = [i.person.trim(), bank, num].filter(Boolean).join(" ");
  const tabs = await targetTabs();
  const writes: { range: string; values: string[][] }[] = [];
  let masterRow = 0;
  for (const tab of tabs) {
    const u = await readU(tab);
    if (u.includes(name)) throw new Error(`มีบัญชี "${name}" อยู่แล้วในแท็บ ${tab}`);
    let idx = u.length;
    while (idx > 0 && !u[idx - 1]) idx--;
    const row = idx + 2;
    if (tab === MASTER) masterRow = row;
    writes.push({ range: a1(tab, `U${row}`), values: [[name]] });
  }
  const [map = []] = await s.batchGet([s.rng(MAP_TAB, "A2:B600")]);
  let m = map.length;
  while (m > 0 && !(map[m - 1]?.[1] ?? "").trim()) m--;
  const code = i.code || (num ? slipKeyFor(bank, num) : "");
  writes.push({ range: a1(MAP_TAB, `A${m + 2}:G${m + 2}`), values: [[code, name, bank, num, "", "", String(masterRow)]] });
  await batchWrite(writes);
  return { name, row: masterRow };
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
  if (mi >= 0) writes.push({ range: a1(MAP_TAB, `B${mi + 2}:D${mi + 2}`), values: [[name, bank, num]] });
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
  const { floatingTotal, creditCutTotal } = await import("./pending");
  const nsOf = (di: number) => (data[2 * n + di] ?? []).map((r) => ({ type: String(r?.[0] ?? ""), amount: r?.[2] }));
  const floating = days.map((day, di) => ({ day, ...floatingTotal(nsOf(di)) }));
  const creditCut = days.map((day, di) => ({ day, ...creditCutTotal(nsOf(di)) }));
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

// ---- Today's transactions -------------------------------------------------
export async function updateTx(i: { row: number; tab?: string | undefined; kind: "transfer" | "withdraw"; from: string; to?: string | undefined; amount: number; fee?: number | undefined; time: string; author: string }) {
  const tab = i.tab && isDateTab(i.tab) ? i.tab : tabNameFor();
  if (i.row < 2) throw new Error("แถวไม่ถูกต้อง");
  const [cur = []] = await s.batchGet([s.rng(tab, `B${i.row}:C${i.row}`)]);
  const note = cur[0]?.[1] ?? "";
  // Editing must never stamp the current time: keep the row's original time unless a valid new one is given.
  const time = /^\d{2}:\d{2}$/.test(i.time) ? i.time : (cur[0]?.[0] ?? "");
  const fee = i.fee ? -Math.abs(i.fee) : "-";
  const values = i.kind === "withdraw"
    ? [i.author, time, note, i.from, "กดเงิน", "", -i.amount, "", "", "", fee, "สำเร็จ"]
    : [i.author, time, note, i.from, "ย้ายเงิน", "", -i.amount, i.to ?? "", "รับเงิน", "", fee, "สำเร็จ"];
  await s.writeRow(tab, i.row, values);
  return { tab, row: i.row };
}

/** Delete a transaction and move the rows below up by rewriting their values (A–I, K–L).
 * Never use deleteRange here: it shrinks the row-2 formula ranges (J, X, Z, AA, AB) and breaks the totals. */
export async function deleteTx(row: number, view?: string) {
  const tab = view && isDateTab(view) ? view : tabNameFor();
  if (row < 2) throw new Error("แถวไม่ถูกต้อง");
  const d = await s.sheetsFetch<any>(`/values/${s.rng(tab, `A${row + 1}:L534`)}?valueRenderOption=FORMULA`);
  const below: any[][] = d.values ?? [];
  const n = below.length;
  const pad = (r: any[]) => Array.from({ length: 12 }, (_, k) => r[k] ?? "");
  const data = n ? [
    { range: a1(tab, `A${row}:I${row + n - 1}`), values: below.map((r) => pad(r).slice(0, 9)) },
    { range: a1(tab, `K${row}:L${row + n - 1}`), values: below.map((r) => pad(r).slice(10, 12)) },
  ] : [];
  if (data.length) await s.sheetsFetch(`/values:batchUpdate`, { method: "POST", body: JSON.stringify({ valueInputOption: "USER_ENTERED", data }) });
  const last = row + n;
  await s.sheetsFetch(`/values:batchClear`, { method: "POST", body: JSON.stringify({ ranges: [a1(tab, `A${last}:I${last}`), a1(tab, `K${last}:L${last}`)] }) });
  return { tab, row };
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
  const values = t.map((r) => {
    const n = (r[0] ?? "").trim();
    if (!n) return [""];
    const v = net.get(n);
    if (v === undefined || v === "") { missing.push(n); return [""]; }
    matched++;
    return [v];
  });
  if (values.length) await batchWrite([{ range: a1(today, `W2:W${values.length + 1}`), values }]);
  return { from: prev, to: today, matched, missing };
}

/** Clear the opening balance (W) of a daily tab. */
export async function clearCarry(view?: string) {
  const tab = view && isDateTab(view) ? view : tabNameFor();
  await s.sheetsFetch(`/values:batchClear`, { method: "POST", body: JSON.stringify({ ranges: [a1(tab, `W2:W${LAST}`)] }) });
  return { tab };
}

/** Write per-account totals into today's AD (deposits, +) or AE (withdrawals, −); replaces the whole column. */
export async function writeDepWd(kind: "deposit" | "withdraw" | "floating", totals: { name: string; amount: number }[], tab?: string, creditCut?: number, floating?: number) {
  const today = tab && isDateTab(tab) ? tab : tabNameFor();
  const tabs = (await s.listTabs()).map((t) => t.title);
  if (!tabs.includes(today)) throw new Error(`ยังไม่มีแท็บ ${today}`);
  if (kind === "floating") {
    if (totals.length || creditCut !== undefined || floating === undefined) throw new Error("ข้อมูลฝากลอยไม่ถูกต้อง");
    await setImportedStandalone(today, floating, "floating");
    return { tab: today, col: "N–S", written: floating > 0 ? 1 : 0, missing: [] as string[] };
  }
  const col = kind === "deposit" ? "AD" : "AE";
  const sign = kind === "deposit" ? 1 : -1;
  const by = new Map(totals.map((t) => [t.name, t.amount]));
  const u = await readU(today);
  let written = 0;
  const values = u.map((n) => { const v = by.get(n); if (v === undefined) return [""]; written++; return [sign * v]; });
  if (values.length) await batchWrite([{ range: a1(today, `${col}2:${col}${values.length + 1}`), values }]);
  if (kind === "withdraw") await setCreditCut(today, creditCut ?? 0);
  if (kind === "deposit" && floating !== undefined) await setImportedStandalone(today, floating, "floating");
  return { tab: today, col, written, missing: totals.filter((t) => !u.includes(t.name)).map((t) => t.name) };
}

/** Replace the day's single credit-cut N–S row (P and Q = ตัดเครดิต so no account SUMIF matches); 0 clears it. */
async function setCreditCut(tab: string, amount: number) {
  return setImportedStandalone(tab, amount, "creditCut");
}

async function setImportedStandalone(tab: string, amount: number, kind: "floating" | "creditCut") {
  const { CREDIT_CUT, FLOATING_DEPOSIT, isImportedCreditCut, isImportedFloating, pendingValues } = await import("./pending");
  const marker = kind === "floating" ? FLOATING_DEPOSIT : CREDIT_CUT;
  const owns = kind === "floating" ? isImportedFloating : isImportedCreditCut;
  const values = amount ? pendingValues({ author: "นำเข้า", time: "", account: marker, type: marker, detail: kind === "floating" ? "จากรายการเติมเงิน SOS" : "จากรายการถอน", amount }) : [];
  await s.serialize(async () => {
    const [rows = []] = await s.batchGet([s.rng(tab, `N2:S${LAST}`)], true);
    const found = rows.map((r, i) => ({ r, row: i + 2 })).filter((x) => owns(x.r));
    const [keep, ...extra] = found;
    if (found.length) {
      const fresh = await s.batchGet(found.map((x) => s.rng(tab, `N${x.row}:S${x.row}`)), true);
      if (found.some((x, i) => !owns(fresh[i]?.[0] ?? []) || JSON.stringify(fresh[i]?.[0]) !== JSON.stringify(x.r))) throw new Error("รายการเปลี่ยนแล้ว กรุณาดึงข้อมูลใหม่");
    }
    if (extra.length) await s.sheetsFetch(`/values:batchClear`, { method: "POST", body: JSON.stringify({ ranges: extra.map((x) => a1(tab, `N${x.row}:S${x.row}`)) }) });
    if (!amount) {
      if (keep) await s.sheetsFetch(`/values:batchClear`, { method: "POST", body: JSON.stringify({ ranges: [a1(tab, `N${keep.row}:S${keep.row}`)] }) });
      return;
    }
    const write = (row: number) => batchWrite([{ range: a1(tab, `N${row}:S${row}`), values: [values] }]);
    if (keep) {
      const [fresh = []] = await s.batchGet([s.rng(tab, `N${keep.row}:S${keep.row}`)], true);
      if (!owns(fresh[0] ?? []) || JSON.stringify(fresh[0]) !== JSON.stringify(keep.r)) throw new Error("รายการเปลี่ยนแล้ว กรุณาดึงข้อมูลใหม่");
      await write(keep.row);
      const [confirmed = []] = await s.batchGet([s.rng(tab, `N${keep.row}:S${keep.row}`)], true);
      if (!owns(confirmed[0] ?? []) || Number(confirmed[0]?.[5]) !== amount) throw new Error("ตรวจยอดนำเข้าหลังบันทึกไม่ตรง กรุณาดึงข้อมูลใหม่");
      return;
    }
    let last = 1;
    rows.forEach((r, i) => { if (r.some((v) => String(v ?? "").trim())) last = i + 2; });
    await s.claimRow({ tab, start: last + 1, cols: "N#:S#", used: (r) => r.some((v) => String(v ?? "").trim() !== ""), write,
      mine: (r) => owns(r) && Math.abs(Number(String(r[5] ?? "").replace(/,/g, "")) - amount) < 0.005 });
  });
}

/** Create the next daily tab (after the latest existing one) from the ต้นฉบับ template. */
export async function addNextDay() {
  const { nextDailyTab } = await import("./ledger");
  const tabs = (await s.listTabs()).map((t) => t.title);
  const name = nextDailyTab(tabs, tabNameFor());
  const created = await s.ensureTab(name);
  return { name, created };
}

/** Display exactly the daily sheet's calculated U:AF values. */
export async function daySummary(tab: string) {
  const { sheetDaily } = await import("./daily-review");
  const tabs = (await s.listTabs()).map((t) => t.title).filter(isDateTab).sort((a, b) => { const k = (x: string) => dg(x).slice(4) + dg(x).slice(2, 4) + dg(x).slice(0, 2); return k(b).localeCompare(k(a)); });
  const pick = tab || tabs[0] || "";
  if (!tabs.includes(pick)) return { tab: pick, tabs, floating: { total: 0, count: 0 }, creditCut: { total: 0, count: 0 }, ...sheetDaily([]) };
  const [grid = [], ns = []] = await s.batchGet([s.rng(pick, `U1:AF${LAST}`), s.rng(pick, `Q2:S${LAST}`)]);
  const { floatingTotal, creditCutTotal } = await import("./pending");
  const nsRows = ns.map((r) => ({ type: String(r?.[0] ?? ""), amount: r?.[2] }));
  return { tab: pick, tabs, floating: floatingTotal(nsRows), creditCut: creditCutTotal(nsRows), ...sheetDaily(grid) };
}

/** Clear a daily tab's hand-typed deposit (AD) and/or withdrawal (AE) column. */
export async function clearDepWd(kind: "deposit" | "withdraw" | "both", tab: string) {
  if (!isDateTab(tab)) throw new Error("แท็บไม่ถูกต้อง");
  const cols = kind === "both" ? ["AD", "AE"] : [kind === "deposit" ? "AD" : "AE"];
  await s.sheetsFetch(`/values:batchClear`, { method: "POST", body: JSON.stringify({ ranges: cols.map((c) => a1(tab, `${c}2:${c}${LAST}`)) }) });
  if (kind !== "deposit") await setCreditCut(tab, 0);
  if (kind !== "withdraw") await setImportedStandalone(tab, 0, "floating");
  return { tab, cols };
}
