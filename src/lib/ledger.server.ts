import { accountMutationSnapshot } from "./account-mutation-snapshot";
import { transactionRowSnapshot } from "./transaction-snapshot";
import { z } from "zod";
import { bangkokTime, matchAccount, normalizeBank, tabNameFor, toNum, type LedgerTx, type MasterAccount } from "./ledger";
import * as sheets from "./sheets.server";
import { latestSlips, visibleSlips, type SlipHistory } from "./daily-review";
import { pendingValues } from "./pending";
import { ACCOUNT_LIMITS_TAB, accountLimitKey, readAccountLimits } from "./account-limits";
import { CLOSED_ACCOUNTS_TAB, readClosedAccounts, closedOnDay, isClosedAccount } from "./closed-accounts";

import { dg, isDailyTab as isDateTab } from "./ledger";
const tabOrder = (x: string) => { const t = dg(x); return Number(t.slice(4, 6) + t.slice(2, 4) + t.slice(0, 2)); };

const LOG = "Slip Log";
export async function loadState(view?: string, fresh = false) {
  const s = sheets;
  const tabs = (await s.listTabs()).map((t) => t.title);
  const today = view && isDateTab(view) && tabs.includes(view) ? view : tabNameFor();
  const dated = tabs.filter(isDateTab).sort((a, b) => tabOrder(a) - tabOrder(b));
  const hasToday = tabs.includes(today);
  const source = hasToday ? today : (dated[dated.length - 1] ?? "ต้นฉบับ");
  const prev = dated.filter((t) => tabOrder(t) < tabOrder(today)).pop();
  const ranges = [s.rng(source, "U2:AH534"), s.rng("Slip Account Mapping", "A2:G400"), s.rng(source, "A2:L800")];
  if (prev) ranges.push(s.rng(prev, "C2:C800"));
  const limitIndex = ranges.length;
  if (tabs.includes(ACCOUNT_LIMITS_TAB)) ranges.push(s.rng(ACCOUNT_LIMITS_TAB, "A2:C1000"));
  const closedIndex = ranges.length;
  if (tabs.includes(CLOSED_ACCOUNTS_TAB)) ranges.push(s.rng(CLOSED_ACCOUNTS_TAB, "A2:I1000"));
  const grids = await s.batchGet(ranges, fresh);
  const [uRows = [], mapRows = [], txRows = []] = grids;
  const prevNotes = prev ? grids[3] : undefined;
  const limits = readAccountLimits(tabs.includes(ACCOUNT_LIMITS_TAB) ? grids[limitIndex] ?? [] : []);
  const closedAccounts = closedOnDay(readClosedAccounts(tabs.includes(CLOSED_ACCOUNTS_TAB) ? grids[closedIndex] ?? [] : []), today);

  const codes = new Map<string, string>();
  for (const r of mapRows) if (r[0] && r[1]) codes.set(r[1].trim(), String(r[0]).trim());

  const accounts: MasterAccount[] = [];
  uRows.forEach((r, i) => {
    const name = (r[0] ?? "").trim();
    if (!name) return;
    const num = (name.match(/(\d{6,})\s*$/)?.[1] ?? "").trim();
    accounts.push({
      row: i + 2,
      mutationSnapshot: accountMutationSnapshot(today, source, i + 2, r),
      name,
      bank: (r[1] ?? "").trim(),
      number: num,
      limit: limits.get(accountLimitKey(r[1] ?? "", num)) ?? null,
      code: codes.get(name),
      carry: toNum(r[2]),
      received: toNum(r[3]),
      cashIn: toNum(r[4]),
      moved: toNum(r[5]),
      withdrawn: toNum(r[6]),
      fee: toNum(r[7]),
      outstanding: toNum(r[8]),
      deposits: r[9] ?? "",
      withdrawals: r[10] ?? "",
      net: toNum(r[11]),
      status: r[12] ?? "",
      group: r[13] ?? "",
    });
  });

  const transactions: LedgerTx[] = hasToday
    ? txRows
        .map((r, i) => ({
          row: i + 2,
          author: r[0] ?? "",
          time: r[1] ?? "",
          note: r[2] ?? "",
          from: r[3] ?? "",
          fromType: r[4] ?? "",
          out: r[6] ?? "",
          to: r[7] ?? "",
          toType: r[8] ?? "",
          in: r[9] ?? "",
          fee: r[10] ?? "",
          status: r[11] ?? "",
        }))
        .filter((t) => t.time || t.from || t.to)
    : [];
  // Column C holds "[BANK] REF:<ref>" (older rows: "REF:<ref>"); index by the REF part.
  const refs = new Set<string>();
  const addRef = (v: string) => { const m = v.match(/REF:\S+/); if (m) refs.add(m[0]); };
  for (const t of transactions) addRef(t.note);
  for (const r of prevNotes ?? []) if (r[0]) addRef(String(r[0]));
  return { today, hasToday, source, dated, accounts: accounts.filter((a) => !isClosedAccount(a.name, a.bank, closedAccounts)), closedAccounts, transactions, refs, txRows, sheets: s };
}

export const SaveInput = z.object({
  kind: z.enum(["transfer", "withdraw"]),
  from: z.string().min(1).max(200),
  to: z.string().max(200).optional(),
  amount: z.number().positive().max(100_000_000),
  fee: z.number().min(0).max(100_000).optional(),
  time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  author: z.string().min(1).max(60),
  reference: z.string().max(80).optional(),
  slipBank: z.string().max(40).optional(),
});

type State = Awaited<ReturnType<typeof loadState>>;
/** Reuse account state, but re-check slip references inside the serialized write boundary. */
export async function save(input: z.infer<typeof SaveInput>, state?: State, tab?: string) {
  const st = state && (!tab || tab === state.today) ? state : await loadState(tab);
  if (tab && st.today !== tab) throw new Error(`ไม่พบแท็บ ${tab}`);
  if (input.reference && st.refs.has(`REF:${input.reference}`))
    throw new Error("สลิปซ้ำ: เลขอ้างอิงนี้ถูกบันทึกแล้ว");
  const s = st.sheets;
  const created = await s.ensureTab(st.today);
  const [rows = [], uList = []] = created || !st.hasToday
    ? await s.batchGet([s.rng(st.today, "A1:L800"), s.rng(st.today, "U2:U534")])
    : [[[], ...st.txRows], st.accounts.map((a) => [a.name])];
  // Columns D/H have strict dropdowns sourced from U2:U534; a name outside that list is rejected by the sheet.
  const allowed = new Set(uList.map((r) => (r[0] ?? "").trim()).filter(Boolean));
  const ok = (n?: string) => !!n?.trim() && allowed.has(n.trim());
  const required = input.kind === "withdraw" ? [input.from] : [input.from, input.to];
  const bad = required.filter((n) => !ok(n)).map((n) => n || "ไม่ได้เลือกบัญชี");
  let last = 1;
  rows.forEach((r, i) => {
    if ([0, 1, 3, 6, 7, 9].some((c) => (r[c] ?? "").toString().trim())) last = i + 1;
  });
  const time = input.time ?? bangkokTime();
  const fee = input.fee ? -Math.abs(input.fee) : "-";
  const bankTag = input.slipBank ? `[${normalizeBank(input.slipBank)}] ` : "";
  const baseNote = input.reference ? `${bankTag}REF:${input.reference}` : bankTag.trim();
  // Unknown accounts would be rejected by the strict dropdown: leave the cell blank, keep the name in C, mark รอตรวจ.
  const note = bad.length ? `${baseNote} ไม่พบ: ${bad.join(", ")}`.trim() : baseNote;
  const status = bad.length || !input.amount ? "รอตรวจ" : "สำเร็จ";
  const from = ok(input.from) ? input.from : "";
  const to = ok(input.to) ? input.to ?? "" : "";
  const values =
    input.kind === "withdraw"
      ? [input.author, time, note, from, "กดเงิน", "", -input.amount, "", "", "", fee, status]
      : [input.author, time, note, from, "ย้ายเงิน", "", -input.amount, to, "รับเงิน", input.amount, fee, status];
  const used = (r: string[]) => [0, 1, 3, 6, 7].some((c) => String(r[c] ?? "").trim() !== "");
  const row = await s.serialize(async () => {
    if (input.reference) {
      // The original OCR and retries may both have loaded state before either wrote.
      // Read uncached REF columns after acquiring the same queue used for row writes.
      const prev = st.dated.filter((t) => tabOrder(t) < tabOrder(st.today)).pop();
      const ranges = [s.rng(st.today, "C2:C800")];
      if (prev) ranges.push(s.rng(prev, "C2:C800"));
      const notes = await s.batchGet(ranges, true);
      if (notes.some((rows) => rows.some((r) => String(r[0] ?? "").match(/REF:(\S+)/)?.[1] === input.reference)))
        throw new Error("สลิปซ้ำ: เลขอ้างอิงนี้ถูกบันทึกแล้ว");
    }
    return s.claimRow({
      tab: st.today, start: last + 1, cols: "A#:L#", used,
      write: (r) => s.writeRow(st.today, r, values, allowed),
      mine: (r) => String(r[0] ?? "") === String(input.author) && String(r[2] ?? "") === note && String(r[3] ?? "") === from && String(r[7] ?? "") === String(values[7] ?? "") && String(r[8] ?? "") === String(values[8] ?? ""),
    });
  });
  return { tab: st.today, row, created, status, missing: bad };
}


export async function scanImage(image: string) {
  const { readSlip } = await import("./ai.server");
  const [slip, st] = await Promise.all([readSlip(image), loadState()]);
  const from = matchAccount(st.accounts, { number: slip.from_account, name: slip.from_name, bank: slip.from_bank, issuer: slip.from_bank });
  const to = matchAccount(st.accounts, { number: slip.to_account, name: slip.to_name, bank: slip.to_bank, issuer: slip.from_bank });
  const ref = slip.reference?.trim();
  let duplicate: string | null = null;
  if (ref && st.refs.has(`REF:${ref}`)) duplicate = "เลขอ้างอิงนี้ถูกบันทึกไปแล้ว";
  return { slip, fromName: from?.name ?? null, toName: to?.name ?? null, duplicate, state: st };
}

/** Resolve a 4-digit command code. Several matches → a placeholder name (not in the dropdown) so save() logs it as รอตรวจ for manual pick. */


export type SlipLogEntry = SlipHistory;

let logReady = false;
export async function logSlip(e: Omit<SlipLogEntry, "tab" | "time"> & { tab?: string | undefined; time?: string | undefined }) {
  if (!logReady) {
    if (!(await sheets.listTabs()).some((t) => t.title === LOG)) {
      await sheets.sheetsFetch(`:batchUpdate`, { method: "POST", body: JSON.stringify({ requests: [{ addSheet: { properties: { title: LOG } } }] }) });
    }
    await sheets.sheetsFetch(`/values/${sheets.rng(LOG, "A1:K1")}?valueInputOption=RAW`, { method: "PUT", body: JSON.stringify({ values: [["แท็บ", "เวลารับ", "ข้อความ", "ผล", "เลขอ้างอิง", "ยอด", "แถว", "หมายเหตุ", "ข้อมูลสลิป", "แชต", "รหัสรูป Telegram"]] }) });
    logReady = true;
  }
  const values = [[e.tab ?? tabNameFor(), e.time ?? bangkokTime(), e.msgId, e.result, e.ref, e.amount, e.row, e.note.slice(0, 1000), e.raw ?? "", e.chatId ?? "", e.fileId ?? ""]];
  await sheets.sheetsFetch(`/values/${sheets.rng(LOG, "A:K")}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: "POST", body: JSON.stringify({ values }) });
}

export async function findMissing(tab?: string) {
  const day = tab && isDateTab(tab) ? tab : tabNameFor();
  const titles = (await sheets.listTabs()).map((t) => t.title);
  const empty = { tab: day, received: 0, ok: 0, entries: [] as SlipLogEntry[], missing: [] as (SlipLogEntry & { reason: string })[] };
  if (!titles.includes(LOG)) return empty;
  const [log = [], notes = []] = await sheets.batchGet([sheets.rng(LOG, "A2:K"), ...(titles.includes(day) ? [sheets.rng(day, "C2:C800")] : [])]);
  const refs = new Set(notes.map((r) => String(r[0] ?? "").match(/REF:(\S+)/)?.[1]).filter(Boolean));
  const entries = visibleSlips(latestSlips(log, day));
  const missing: (SlipLogEntry & { reason: string })[] = [];
  let ok = 0;
  for (const e of entries) {
    if (e.result === "บันทึก" || e.result === "รอตรวจ") {
      if (e.ref && !refs.has(e.ref)) missing.push({ ...e, reason: "บันทึกแล้วแต่ไม่พบในชีต (อาจถูกลบ)" });
      else ok++;
    } else missing.push({ ...e, reason: e.result });
  }
  return { tab: day, received: entries.length, ok, entries, missing };
}

/** Post a missed slip from its Slip Log entry into its daily tab (no need to resend the photo). */
// Shared with Telegram: recovery must never bypass a handler still running in this instance.
const processingSlips = new Map<string, { msgId: string; chatId: string }>();
function slipProcessing(msgId: string, chatId = "") {
  return [...processingSlips.values()].some((p) => p.msgId === msgId && (!chatId || !p.chatId || p.chatId === chatId));
}
export function claimSlipProcessing(msgId: string, chatId = "") {
  if (slipProcessing(msgId, chatId)) return false;
  processingSlips.set(JSON.stringify([chatId, msgId]), { msgId, chatId });
  return true;
}
export function releaseSlipProcessing(msgId: string, chatId = "") {
  processingSlips.delete(JSON.stringify([chatId, msgId]));
}

export async function repostSlip(tab: string, msgId: string, pickFrom?: string, pickTo?: string, chatId?: string) {
  // Lock per slip: a second click/tab while the first is still writing is rejected instead of writing twice.
  if (!claimSlipProcessing(msgId, chatId)) throw new Error("สลิปนี้กำลังลงรายการอยู่ กรุณารอสักครู่");
  try { return await repostOnce(tab, msgId, pickFrom, pickTo, chatId); } finally { releaseSlipProcessing(msgId, chatId); }
}

async function repostOnce(tab: string, msgId: string, pickFrom?: string, pickTo?: string, chatId?: string) {
  const s = sheets;
  const [log = [], notes = [], times = []] = await s.batchGet([s.rng(LOG, "A2:K"), s.rng(tab, "C2:C800"), s.rng(tab, "A2:L800")], true);
  const row = [...log].reverse().find((r) => r[0] === tab && r[2] === msgId && (!chatId || r[9] === chatId));
  if (!row) throw new Error("ไม่พบรายการใน Slip Log");
  const sheetRefs = new Set(notes.map((r) => String(r[0] ?? "").match(/REF:(\S+)/)?.[1]).filter(Boolean));
  const logRef = (row[4] ?? "").trim();
  if (logRef && sheetRefs.has(logRef)) throw new Error("สลิปนี้ลงชีตแล้ว (เลขอ้างอิงซ้ำ)");
  if (!logRef && String(row[7] ?? "").startsWith("ลงย้อนหลัง") && times.some((r, i) => String(i + 2) === row[6] && r[3])) throw new Error("สลิปนี้ลงรายการย้อนหลังไปแล้ว");
  if (row[3] === "ซ้ำ" || row[3] === "ไม่ใช่สลิป") throw new Error("รูปนี้ไม่ต้องลงรายการ");
  let slip: any = null;
  try { slip = row[8] ? JSON.parse(row[8]) : null; } catch { /* legacy entry */ }
  if ((!slip?.amount && !toNum(row[5])) || (row[10] && row[3] === "อ่านไม่สำเร็จ")) {
    if (!row[10]) throw new Error("ไม่มีรหัสรูปเดิม — กรุณาส่งรูปเข้าบอทใหม่");
    try {
      const { downloadAsDataUrl } = await import("./telegram.server");
      const { readSlip } = await import("./ai.server");
      slip = await readSlip(await downloadAsDataUrl(row[10]));
    } catch (error) {
      await logSlip({ tab, time: row[1], msgId, chatId: row[9], fileId: row[10], result: "อ่านไม่สำเร็จ", ref: row[4] ?? "", amount: row[5] ?? "", row: "", note: String(error) });
      throw error;
    }
    await logSlip({ tab, time: row[1], msgId, chatId: row[9], fileId: row[10], result: slip.is_slip ? "อ่านแล้ว" : "ไม่ใช่สลิป", ref: slip.reference ?? "", amount: String(slip.amount ?? ""), row: "", note: "อ่านใหม่", raw: JSON.stringify(slip) });
    if (!slip.is_slip) throw new Error("รูปนี้ไม่ใช่สลิป — ซ่อนจากรายการตรวจแล้ว");
  }
  const amount = Number(slip?.amount ?? toNum(row[5]));
  if (!amount) throw new Error("อ่านยอดเงินไม่ได้ — กรุณาส่งรูปชัดเจนเข้าบอทใหม่");
  const st = await loadState(tab, true);
  if (st.today !== tab) throw new Error(`ไม่พบแท็บ ${tab}`);
  const from = pickFrom || (slip && matchAccount(st.accounts, { number: slip.from_account, name: slip.from_name, bank: slip.from_bank, issuer: slip.from_bank })?.name);
  const to = pickTo || (slip && matchAccount(st.accounts, { number: slip.to_account, name: slip.to_name, bank: slip.to_bank, issuer: slip.from_bank })?.name)
    || (slip ? `${slip.to_name ?? ""} ${slip.to_bank ?? ""} ${slip.to_account ?? ""}`.trim() : "");
  if (!from) {
    await logSlip({ tab, time: row[1], msgId, chatId: row[9], fileId: row[10], result: "จับคู่ไม่ได้", ref: slip?.reference ?? row[4] ?? "", amount: String(amount), row: "", note: "ต้องเลือกบัญชีต้นทาง", raw: JSON.stringify(slip) });
    throw new Error("ต้องเลือกบัญชีต้นทาง — เปิดตรวจสลิปตกหล่นใหม่เพื่อเลือกบัญชี");
  }
  const ref = (slip?.reference ?? row[4] ?? "").trim() || undefined;
  if (!ref && st.transactions.some((t) => t.from === from && t.to === to && t.time === slip?.time && Math.abs(toNum(t.out)) === amount)) throw new Error("พบรายการเวลา บัญชี และยอดเดียวกันแล้ว — ไม่ลงซ้ำ");
  if (ref && st.refs.has(`REF:${ref}`)) {
    await logSlip({ tab, time: row[1], msgId, chatId: row[9], fileId: row[10], result: "ซ้ำ", ref, amount: String(amount), row: "", note: "เลขอ้างอิงนี้ลงชีตแล้ว", raw: JSON.stringify(slip) });
    throw new Error("สลิปนี้ลงชีตแล้ว — ไม่ลงซ้ำ");
  }
  let saved: Awaited<ReturnType<typeof save>>;
  try { saved = await save({ kind: "transfer", from, to, amount, fee: slip?.fee || undefined,
    time: slip?.time && /^\d{2}:\d{2}$/.test(slip.time) ? slip.time : undefined,
    reference: ref, slipBank: slip?.from_bank || undefined, author: "บอท",
  }, st, tab); } catch (error) {
    await logSlip({ tab, time: row[1], msgId, chatId: row[9], fileId: row[10], result: "บันทึกไม่สำเร็จ", ref: ref ?? "", amount: String(amount), row: "", note: String(error), raw: JSON.stringify(slip) });
    throw error;
  }
  await logSlip({ tab, time: row[1], msgId, chatId: row[9], fileId: row[10], result: saved.status === "รอตรวจ" ? "รอตรวจ" : "บันทึก", ref: ref ?? "", amount: String(amount), row: String(saved.row), note: `ลงย้อนหลัง ${from} → ${to}`, raw: JSON.stringify(slip) });
  return saved;
}

// ---- Auto-retry slips that failed only at the OCR/AI step (credits, rate limit, transient) ----
// Triggered from the Telegram webhook right after a successful OCR, which proves the AI gateway is back.
// Confirmed OCR failures and received receipts; active handlers share the repost lock.
// Guards: bounded batch, one pass at a time, serialized save REF recheck, AI circuit breaker.
const autoRetryable = (r: string[]) =>
  !!r[10] && !slipProcessing(String(r[2] ?? ""), String(r[9] ?? "")) &&
  (r[3] === "รับรูป" || r[3] === "อ่านไม่สำเร็จ" || (r[3] === "รอตรวจ" && String(r[7] ?? "").startsWith("อ่านไม่สำเร็จ")));
const AI_DOWN = /เครดิต AI หมด|ระบบ AI ไม่ว่าง|AI ยังไม่พร้อมใช้งาน/;
let autoRetryRunning = false;
export async function retryUnreadSlips(limit = 3) {
  const out = { tried: 0, saved: 0, stopped: "" };
  if (autoRetryRunning) { out.stopped = "กำลังอ่านย้อนหลังอยู่แล้ว"; return out; }
  autoRetryRunning = true;
  try {
    const [log = []] = await sheets.batchGet([sheets.rng(LOG, "A2:K")], true);
    const latest = new Map<string, string[]>();
    for (const r of log) if (r[0] && r[2]) latest.set(`${r[0]}|${r[9] ?? ""}|${r[2]}`, r);
    const candidates = [...latest.values()].filter(autoRetryable).slice(0, Math.max(1, Math.min(limit, 10)));
    for (const r of candidates) {
      out.tried++;
      try {
        const saved = await repostSlip(String(r[0]), String(r[2]), undefined, undefined, r[9] ? String(r[9]) : undefined);
        if (saved.status !== "รอตรวจ") out.saved++;
      } catch (e) {
        const msg = String((e as Error)?.message ?? e);
        if (AI_DOWN.test(msg)) { out.stopped = msg; break; } // 402/429/5xx from the AI gateway: stop this pass, retry on the next successful OCR
      }
    }
    if (out.stopped && out.stopped !== "กำลังอ่านย้อนหลังอยู่แล้ว")
      await logSlip({ msgId: "-", result: "หยุดอ่านอัตโนมัติ", ref: "", amount: "", row: "", note: out.stopped.slice(0, 200) });
    return out;
  } finally {
    autoRetryRunning = false;
  }
}

// ---- Manual entries from the web: ค่าคงค้าง columns N–S of the daily tab ----
export async function listPending(tab?: string) {
  const st = await loadState(tab);
  const [rows = []] = await st.sheets.batchGet([st.sheets.rng(st.today, "N2:S534")]);
  const items = rows.map((r, i) => ({ row: i + 2, author: r[0] ?? "", time: r[1] ?? "", account: r[2] ?? "", type: r[3] ?? "", detail: r[4] ?? "", amount: r[5] ?? "" }))
    .filter((r) => !["ฝากลอย", "ตัดเครดิต"].includes(r.type.trim()) && [r.author, r.time, r.account, r.type, r.detail, r.amount].some((v) => String(v).trim()));
  return { tab: st.today, items };
}

export async function addPending(i: { author: string; time?: string | undefined; account: string; type: string; detail: string; amount: number; tab?: string | undefined }) {
  const st = await loadState(i.tab || undefined, true);
  if (i.tab && st.today !== i.tab) throw new Error(`ไม่พบแท็บ ${i.tab}`);
  const s = st.sheets;
  await s.ensureTab(st.today);
  const [rows = []] = await s.batchGet([s.rng(st.today, "N2:S534")], true);
  let last = 1;
  rows.forEach((r, idx) => { if (r.some((v) => String(v ?? "").trim())) last = idx + 2; });
  const values = pendingValues({ ...i, time: i.time || bangkokTime() });
  const row = await s.serialize(() => s.claimRow({
    tab: st.today, start: last + 1, cols: "N#:S#",
    used: (r) => r.some((v) => String(v ?? "").trim() !== ""),
    write: (r) => writePending(st.today, r, values),
    mine: (r) => String(r[0] ?? "") === i.author && String(r[2] ?? "") === i.account && String(r[4] ?? "") === i.detail && Math.abs(toNum(r[5]) - i.amount) < 0.005,
  }));
  return { tab: st.today, row };
}

async function writePending(tab: string, row: number, values: (string | number)[]) {
  await sheets.sheetsFetch(`/values:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({ valueInputOption: "USER_ENTERED", data: [{ range: `'${tab.replace(/'/g, "''")}'!N${row}:S${row}`, values: [values] }] }),
  });
}

/** Rows typed by people on the web (not the bot, not slips) so they can be edited or deleted. */
export async function listManual(tab?: string) {
  const st = await loadState(tab);
  const [rows = []] = await sheets.batchGet([sheets.rng(st.today, "A2:L800")], true);
  const items = rows.map((r, i) => ({ snapshot: transactionRowSnapshot(r), row: i + 2, author: r[0] ?? "", time: r[1] ?? "", note: r[2] ?? "", from: r[3] ?? "", type: r[4] ?? "", out: r[6] ?? "", to: r[7] ?? "", fee: r[10] ?? "", status: r[11] ?? "" }))
    .filter((r) => (r.type === "กดเงิน" || r.type === "ย้ายเงิน") && r.author && r.author !== "บอท" && !/REF:/.test(r.note));
  return { tab: st.today, items };
}

type Expect = { author: string; from: string; amount: number };
async function checkRow(tab: string, row: number, cols: [number, number, number], range: string, e: Expect) {
  if (row < 2) throw new Error("แถวไม่ถูกต้อง");
  const [cur = []] = await sheets.batchGet([sheets.rng(tab, range.replace(/#/g, String(row)))], true);
  const r = cur[0] ?? [];
  const actual = toNum(r[cols[2]]);
  const amountMatches = range === "N#:S#" ? Math.abs(actual - e.amount) < 0.005 : Math.abs(Math.abs(actual) - Math.abs(e.amount)) < 0.005;
  const same = String(r[cols[0]] ?? "") === e.author && String(r[cols[1]] ?? "") === e.from && amountMatches;
  if (!same) throw new Error("ข้อมูลแถวนี้ถูกเปลี่ยนไปแล้ว — กรุณาโหลดหน้าใหม่ก่อนแก้ไข/ลบ");
}

export async function editManualTx(i: { tab: string; row: number; expect: string; kind: "transfer" | "withdraw"; from: string; to?: string | undefined; amount: number; fee?: number | undefined; time: string; author: string }) {
  const { updateTx } = await import("./admin.server");
  return updateTx(i);
}

export async function deleteManualTx(tab: string, row: number, expect: string) {
  const { deleteTx } = await import("./admin.server");
  return deleteTx(row, tab, expect);
}

export async function editPending(i: { tab: string; row: number; expect: Expect; author: string; time: string; account: string; type: string; detail: string; amount: number }) {
  return sheets.serialize(async () => {
    await checkRow(i.tab, i.row, [0, 2, 5], "N#:S#", i.expect);
    await writePending(i.tab, i.row, pendingValues(i));
    return { tab: i.tab, row: i.row };
  });
}

/** Clear (not shift) a pending row: N–S rows are independent and blanks are skipped when listing. */
export async function deletePending(tab: string, row: number, expect: Expect) {
  return sheets.serialize(async () => {
    await checkRow(tab, row, [0, 2, 5], "N#:S#", expect);
    await sheets.sheetsFetch(`/values:batchClear`, { method: "POST", body: JSON.stringify({ ranges: [`'${tab.replace(/'/g, "''")}'!N${row}:S${row}`] }) });
    return { tab, row };
  });
}

/** Summary-only imports never write account or pending cells. */
export async function writeFloatingImport(i: { tab: string; total: number; count: number; kind?: "floating" | "creditCut" | undefined }) {
  return (await import("./summary-extras.server")).writeSummaryExtra(i);
}

/** Stable reference keys survive provisional → completed imports. Never post a future closing amount. */
export async function addCrossDayPending(i: { tab: string; author: string; items: { xferDay: string; doneDay?: string | undefined; xferTime?: string | undefined; doneTime?: string | undefined; amount: number; name: string; ref: string }[] }) {
  const { importDay } = await import("./backoffice");
  const selected = importDay(i.tab);
  if (!selected) throw new Error("วันที่นำเข้าไม่ถูกต้อง");
  const tabOf = (iso: string) => { const [y, m, d] = iso.split("-"); return `${d}/${m}/${String((Number(y) + 543) % 100).padStart(2, "0")}`; };
  return sheets.serialize(async () => {
    const titles = (await sheets.listTabs()).map((t) => t.title);
    let added = 0, skipped = 0;
    const missing = new Set<string>(), unresolved = new Set<string>();
    const loaded = new Map<string, { rows: string[][]; allowed: Set<string> }>();
    for (const it of i.items) {
      if (!it.ref.trim() || !it.name.trim()) { unresolved.add(it.ref || "ไม่มีเลขอ้างอิง"); continue; }
      if (selected !== it.xferDay && selected !== it.doneDay) continue;
      if (it.doneDay && it.doneDay < it.xferDay) throw new Error(`วันสำเร็จก่อนวันโอน: ${it.ref}`);
      const xfer = tabOf(it.xferDay);
      const key = `ข้ามวัน ${it.ref.trim()} โอน ${xfer}`;
      const sides: { iso: string; amount: number; time?: string | undefined }[] = [{ iso: it.xferDay, amount: it.amount, time: it.xferTime }];
      if (it.doneDay === selected) sides.push({ iso: it.doneDay, amount: -it.amount, time: it.doneTime });
      for (const side of sides) {
        const tab = titles.find((t) => importDay(t) === side.iso);
        if (!tab) { missing.add(tabOf(side.iso)); continue; }
        let data = loaded.get(tab);
        if (!data) {
          const [rows = [], names = []] = await sheets.batchGet([sheets.rng(tab, "N2:S534"), sheets.rng(tab, "U2:U534")], true);
          data = { rows, allowed: new Set(names.map((r) => String(r[0] ?? "").trim()).filter(Boolean)) };
          loaded.set(tab, data);
        }
        if (!data.allowed.has(it.name)) { unresolved.add(`${it.ref}: ${it.name} ไม่พบใน ${tab}`); continue; }
        // Recognize the older key which also included the completion date; preserve those rows.
        const existing = data.rows.filter((r) => String(r[3] ?? "") === "โอนข้ามวัน" &&
          (String(r[4] ?? "") === key || String(r[4] ?? "").startsWith(`${key} เติม `)) && Math.sign(toNum(r[5])) === Math.sign(side.amount));
        if (existing.length) {
          if (existing.some((r) => String(r[2] ?? "") !== it.name || Math.abs(toNum(r[5]) - side.amount) >= 0.005))
            throw new Error(`เลขอ้างอิง ${it.ref} มีบัญชีหรือยอดต่างจากเดิม — กรุณาตรวจสอบก่อน`);
          skipped++; continue;
        }
        const values = pendingValues({ author: i.author, time: side.time ?? "", account: it.name, type: "โอนข้ามวัน", detail: key, amount: side.amount });
        let last = 1;
        data.rows.forEach((r, idx) => { if (r.some((v) => String(v ?? "").trim())) last = idx + 2; });
        const row = await sheets.claimRow({
          tab, start: last + 1, cols: "N#:S#", used: (r) => r.some((v) => String(v ?? "").trim() !== ""),
          write: (r) => writePending(tab, r, values),
          mine: (r) => String(r[2] ?? "") === it.name && String(r[4] ?? "") === key && Math.abs(toNum(r[5]) - side.amount) < 0.005,
        });
        data.rows[row - 2] = values.map(String);
        added++;
      }
    }
    return { added, skipped, missing: [...missing], unresolved: [...unresolved] };
  });
}

