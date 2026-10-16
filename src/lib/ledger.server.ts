import { z } from "zod";
import { bangkokTime, matchAccount, normalizeBank, parseCommand, resolveCode, tabNameFor, toNum, type LedgerTx, type MasterAccount } from "./ledger";
import * as sheets from "./sheets.server";

import { dg, isDailyTab as isDateTab } from "./ledger";
const tabOrder = (x: string) => { const t = dg(x); return Number(t.slice(4, 6) + t.slice(2, 4) + t.slice(0, 2)); };

export async function loadState(view?: string) {
  const s = sheets;
  const tabs = (await s.listTabs()).map((t) => t.title);
  const today = view && isDateTab(view) && tabs.includes(view) ? view : tabNameFor();
  const dated = tabs.filter(isDateTab).sort((a, b) => tabOrder(a) - tabOrder(b));
  const hasToday = tabs.includes(today);
  const source = hasToday ? today : (dated[dated.length - 1] ?? "ต้นฉบับ");
  const prev = dated.filter((t) => tabOrder(t) < tabOrder(today)).pop();
  const ranges = [s.rng(source, "U2:AH534"), s.rng("Slip Account Mapping", "A2:G400"), s.rng(source, "A2:L800")];
  if (prev) ranges.push(s.rng(prev, "C2:C800"));
  const [uRows = [], mapRows = [], txRows = [], prevNotes] = await s.batchGet(ranges);

  const codes = new Map<string, string>();
  for (const r of mapRows) if (r[0] && r[1]) codes.set(r[1].trim(), String(r[0]).trim());

  const accounts: MasterAccount[] = [];
  uRows.forEach((r, i) => {
    const name = (r[0] ?? "").trim();
    if (!name) return;
    const num = (name.match(/(\d{6,})\s*$/)?.[1] ?? "").trim();
    accounts.push({
      row: i + 2,
      name,
      bank: (r[1] ?? "").trim(),
      number: num,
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
  return { today, hasToday, source, dated, accounts, transactions, refs, txRows, sheets: s };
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
/** Save one row. Pass a fresh `state` (same tab) to skip re-reading the sheet — keeps a slip at ~2 Sheets calls. */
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
  const ok = (n?: string) => !n || allowed.has(n.trim());
  const bad = [input.from, input.kind === "withdraw" ? undefined : input.to].filter((n) => n && !ok(n)) as string[];
  let last = 1;
  rows.forEach((r, i) => {
    if ([0, 1, 3, 6, 7, 9].some((c) => (r[c] ?? "").toString().trim())) last = i + 1;
  });
  const row = last + 1;
  const time = input.time ?? bangkokTime();
  const fee = input.fee ? -Math.abs(input.fee) : "-";
  const bankTag = input.slipBank ? `[${normalizeBank(input.slipBank)}] ` : "";
  const baseNote = input.reference ? `${bankTag}REF:${input.reference}` : bankTag.trim();
  // Unknown accounts would be rejected by the strict dropdown: leave the cell blank, keep the name in C, mark รอตรวจ.
  const note = bad.length ? `${baseNote} ไม่พบ: ${bad.join(", ")}`.trim() : baseNote;
  const status = bad.length ? "รอตรวจ" : "สำเร็จ";
  const from = ok(input.from) ? input.from : "";
  const to = ok(input.to) ? input.to ?? "" : "";
  const values =
    input.kind === "withdraw"
      ? [input.author, time, note, from, "กดเงิน", "", -input.amount, "", "", "", fee, status]
      : [input.author, time, note, from, "ย้ายเงิน", "", -input.amount, to, "รับเงิน", input.amount, fee, status];
  await s.writeRow(st.today, row, values);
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
  else if (slip.amount && slip.time) {
    const dup = st.transactions.find((t) => t.time === slip.time && Math.abs(toNum(t.out)) === slip.amount && (!from || t.from === from.name));
    if (dup) duplicate = `พบรายการเวลาและยอดเดียวกัน (แถว ${dup.row})`;
  }
  return { slip, fromName: from?.name ?? null, toName: to?.name ?? null, duplicate, state: st };
}

/** Resolve a 4-digit command code. Several matches → a placeholder name (not in the dropdown) so save() logs it as รอตรวจ for manual pick. */
function pick(accounts: MasterAccount[], code: string): string | null {
  const hit = resolveCode(accounts, code);
  if (hit) return hit.name;
  const many = accounts.filter((a) => a.number.endsWith(code));
  return many.length > 1 ? `ซ้ำ ${code}: ${many.map((a) => a.name).join(" / ")}` : null;
}
const isDup = (n: string) => n.startsWith("ซ้ำ ");

export async function executeCommand(command: string, author: string) {
  const cmd = parseCommand(command);
  if (cmd.kind === "error") throw new Error(cmd.message);
  const st = await loadState();
  if (cmd.kind === "withdraw" || cmd.kind === "withdrawCode") {
    const accName = cmd.kind === "withdraw" ? st.accounts.find((a) => a.row === cmd.row)?.name : pick(st.accounts, cmd.code);
    if (!accName) throw new Error(cmd.kind === "withdraw" ? `ไม่พบบัญชีที่แถว U${cmd.row}` : `ไม่พบบัญชี 4 ตัวท้าย ${cmd.code}`);
    const acc = { name: accName };
    const r = await save({ kind: "withdraw", from: acc.name, amount: cmd.amount, fee: cmd.fee, time: cmd.time, author });
    return { ...r, summary: `กดเงิน ${cmd.amount.toLocaleString()} ฿ จาก ${acc.name}${cmd.fee ? ` ค่าธรรมเนียม ${cmd.fee.toLocaleString()} ฿` : ""}` };
  }
  if (cmd.kind === "pending") {
    const name = pick(st.accounts, cmd.code);
    if (!name) throw new Error(`ไม่พบบัญชี 4 ตัวท้าย ${cmd.code}`);
    const dup = isDup(name);
    const acc = { name: dup ? "" : name };
    const detail = dup ? `${cmd.detail} (รอตรวจ ${name})` : cmd.detail;
    const s = st.sheets;
    await s.ensureTab(st.today);
    const [rows = []] = await s.batchGet([s.rng(st.today, "N2:S534")]);
    let last = 1;
    rows.forEach((r, i) => { if (r.some((v) => String(v ?? "").trim())) last = i + 2; });
    const row = last + 1;
    const t = `'${st.today.replace(/'/g, "''")}'`;
    await s.sheetsFetch(`/values:batchUpdate`, {
      method: "POST",
      body: JSON.stringify({
        valueInputOption: "USER_ENTERED",
        data: [{ range: `${t}!N${row}:S${row}`, values: [[cmd.author, cmd.time ?? bangkokTime(), acc.name, "อื่นๆ", detail, -cmd.amount]] }],
      }),
    });
    return { tab: st.today, row, created: false, status: dup ? "รอตรวจ" : "สำเร็จ", missing: [] as string[], summary: `ค่าคงค้าง ${cmd.amount.toLocaleString()} ฿ ${detail} — ${acc.name || "รอเลือกบัญชี"} (โดย ${cmd.author}) ช่อง N–S` };
  }
  const fromName = pick(st.accounts, cmd.fromCode);
  const toName = pick(st.accounts, cmd.toCode);
  if (!fromName) throw new Error(`ไม่พบบัญชีรหัส ${cmd.fromCode}`);
  if (!toName) throw new Error(`ไม่พบบัญชีรหัส ${cmd.toCode}`);
  const from = { name: fromName }, to = { name: toName };
  const r = await save({ kind: "transfer", from: from.name, to: to.name, amount: cmd.amount, time: cmd.time, author });
  return { ...r, summary: `ย้ายเงิน ${cmd.amount.toLocaleString()} ฿ ${from.name} → ${to.name}` };
}

// ---- Slip log: every photo the bot receives is appended to "Slip Log" so missed slips can be found later. ----
const LOG = "Slip Log";
export type SlipLogEntry = { tab: string; time: string; msgId: string; result: string; ref: string; amount: string; row: string; note: string; raw?: string };

let logReady = false;
export async function logSlip(e: Omit<SlipLogEntry, "tab" | "time">) {
  try {
    const s = sheets;
    if (!logReady && !(await s.listTabs()).some((t) => t.title === LOG)) {
      await s.sheetsFetch(`:batchUpdate`, { method: "POST", body: JSON.stringify({ requests: [{ addSheet: { properties: { title: LOG } } }] }) });
      await s.sheetsFetch(`/values/${s.rng(LOG, "A1:I1")}:append?valueInputOption=RAW`, { method: "POST", body: JSON.stringify({ values: [["แท็บ", "เวลารับ", "ข้อความ", "ผล", "เลขอ้างอิง", "ยอด", "แถว", "หมายเหตุ", "ข้อมูลสลิป"]] }) });
    }
    logReady = true;
    const values = [[tabNameFor(), bangkokTime(), e.msgId, e.result, e.ref, e.amount, e.row, e.note.slice(0, 300), (e.raw ?? "").slice(0, 2000)]];
    await s.sheetsFetch(`/values/${s.rng(LOG, "A:I")}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: "POST", body: JSON.stringify({ values }) });
  } catch (err) { console.error("slip log failed", err); }
}

/** Slips the bot received for a tab that are not (or no longer) in the sheet. */
export async function findMissing(tab?: string) {
  const day = tab && isDateTab(tab) ? tab : tabNameFor();
  const s = sheets;
  const titles = (await s.listTabs()).map((t) => t.title);
  if (!titles.includes(LOG)) return { tab: day, received: 0, ok: 0, missing: [] as (SlipLogEntry & { reason: string })[] };
  const [log = [], notes = []] = await s.batchGet([s.rng(LOG, "A2:I5000"), ...(titles.includes(day) ? [s.rng(day, "C2:C800")] : [])]);
  const refs = new Set<string>();
  for (const r of notes) { const m = String(r[0] ?? "").match(/REF:(\S+)/); if (m?.[1]) refs.add(m[1]); }
  // Latest log line per message wins (Telegram may retry).
  const byMsg = new Map<string, SlipLogEntry>();
  for (const r of log) {
    if (r[0] !== day) continue;
    const e = { tab: r[0] ?? "", time: r[1] ?? "", msgId: r[2] ?? "", result: r[3] ?? "", ref: r[4] ?? "", amount: r[5] ?? "", row: r[6] ?? "", note: r[7] ?? "", raw: r[8] ?? "" };
    byMsg.set(e.msgId || `${e.time}-${byMsg.size}`, e);
  }
  const missing: (SlipLogEntry & { reason: string })[] = [];
  let ok = 0;
  for (const e of byMsg.values()) {
    if (e.result === "ไม่ใช่สลิป" || e.result === "ซ้ำ") continue;
    if (e.result === "บันทึก" || e.result === "รอตรวจ") {
      if (e.ref && !refs.has(e.ref)) missing.push({ ...e, reason: "บันทึกแล้วแต่ไม่พบในชีต (อาจถูกลบ)" });
      else ok++;
    } else missing.push({ ...e, reason: e.result });
  }
  return { tab: day, received: byMsg.size, ok, missing };
}

/** Post a missed slip from its Slip Log entry into its daily tab (no need to resend the photo). */
const reposting = new Set<string>();
export async function repostSlip(tab: string, msgId: string, pickFrom?: string, pickTo?: string) {
  // Lock per slip: a second click/tab while the first is still writing is rejected instead of writing twice.
  const key = `${tab}|${msgId}`;
  if (reposting.has(key)) throw new Error("สลิปนี้กำลังลงรายการอยู่ กรุณารอสักครู่");
  reposting.add(key);
  try { return await repostOnce(tab, msgId, pickFrom, pickTo); } finally { reposting.delete(key); }
}

async function repostOnce(tab: string, msgId: string, pickFrom?: string, pickTo?: string) {
  const s = sheets;
  const [log = [], notes = [], times = []] = await s.batchGet([s.rng(LOG, "A2:I5000"), s.rng(tab, "C2:C800"), s.rng(tab, "A2:L800")], true);
  const row = [...log].reverse().find((r) => r[0] === tab && r[2] === msgId);
  if (!row) throw new Error("ไม่พบรายการใน Slip Log");
  const sheetRefs = new Set(notes.map((r) => String(r[0] ?? "").match(/REF:(\S+)/)?.[1]).filter(Boolean));
  const logRef = (row[4] ?? "").trim();
  if (logRef && sheetRefs.has(logRef)) throw new Error("สลิปนี้ลงชีตแล้ว (เลขอ้างอิงซ้ำ)");
  if (!logRef && String(row[7] ?? "").startsWith("ลงย้อนหลัง") && times.some((r, i) => String(i + 2) === row[6] && r[3])) throw new Error("สลิปนี้ลงรายการย้อนหลังไปแล้ว");
  let slip: any = null;
  try { slip = row[8] ? JSON.parse(row[8]) : null; } catch { /* old entry */ }
  const amount = Number(slip?.amount ?? toNum(row[5]));
  if (!amount) throw new Error("ไม่มียอดเงินของสลิปนี้ (รายการเก่า) — กรุณาส่งรูปเข้าบอทใหม่");
  const st = await loadState(tab);
  if (st.today !== tab) throw new Error(`ไม่พบแท็บ ${tab}`);
  const from = pickFrom || (slip && matchAccount(st.accounts, { number: slip.from_account, name: slip.from_name, bank: slip.from_bank, issuer: slip.from_bank })?.name);
  const to = pickTo || (slip && matchAccount(st.accounts, { number: slip.to_account, name: slip.to_name, bank: slip.to_bank, issuer: slip.from_bank })?.name)
    || (slip ? `${slip.to_name ?? ""} ${slip.to_bank ?? ""} ${slip.to_account ?? ""}`.trim() : "");
  if (!from) throw new Error("ต้องเลือกบัญชีต้นทาง");
  const ref = (slip?.reference ?? row[4] ?? "").trim() || undefined;
  const saved = await save({
    kind: "transfer", from, to, amount, fee: slip?.fee || undefined,
    time: slip?.time && /^\d{2}:\d{2}$/.test(slip.time) ? slip.time : undefined,
    reference: ref, slipBank: slip?.from_bank || undefined, author: "บอท",
  }, st, tab);
  const values = [[tab, bangkokTime(), msgId, saved.status === "รอตรวจ" ? "รอตรวจ" : "บันทึก", ref ?? "", String(amount), String(saved.row), `ลงย้อนหลัง ${from} → ${to}`, row[8] ?? ""]];
  await s.sheetsFetch(`/values/${s.rng(LOG, "A:I")}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, { method: "POST", body: JSON.stringify({ values }) });
  return saved;
}
