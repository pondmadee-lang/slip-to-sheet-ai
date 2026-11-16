import { dg, normalizeBank, toNum } from "./ledger";

export const CLOSED_ACCOUNTS_TAB = "บัญชีปิดใช้งาน";
export type ClosedAccount = { name: string; bank: string; number: string; net: number; closedOn: string; displayName: string; aliases: string[]; reopenedOn?: string; restoredName?: string };
const dateKey = (day: string) => { const d = dg(day); return d.slice(4) + d.slice(2, 4) + d.slice(0, 2); };
export const closedAccountKey = (a: Pick<ClosedAccount, "bank" | "number" | "name">) => `${normalizeBank(a.bank)}|${a.number || a.name.trim()}`;
/** A new closure is a new period; never overwrite the previous frozen balance. */
export const closedPeriodKey = (a: ClosedAccount) => `${closedAccountKey(a)}|${a.closedOn}`;
const identityKey = (a: ClosedAccount) => `${a.bank}|${a.number || a.restoredName?.match(/(\d{6,20})\s*$/)?.[1] || a.name.trim()}`;

/** Invalid or conflicting metadata must not silently alter financial totals. */
export function readClosedAccounts(rows: string[][]): ClosedAccount[] {
  const found = new Map<string, ClosedAccount>();
  for (const [i, r] of rows.entries()) {
    if (!r.some((v) => String(v).trim())) continue;
    let aliases: unknown;
    try { aliases = r[6] ? JSON.parse(r[6]) : []; } catch { throw new Error(`ชื่ออ้างอิงบัญชีปิดไม่ถูกต้อง แถว ${i + 2}`); }
    const a = { name: String(r[0] ?? "").trim(), bank: normalizeBank(r[1] ?? ""), number: String(r[2] ?? "").trim(), net: toNum(r[3]), closedOn: String(r[4] ?? ""), displayName: String(r[5] || r[0] || ""), aliases };
    const place = `${i + 2}${a.name ? ` ${a.name}` : ""}`;
    if (!a.name || !a.bank || (a.number && !/^\d{6,20}$/.test(a.number)) || !/^\d{2}\/\d{2}\/\d{2}$/.test(a.closedOn) || !String(r[3] ?? "").trim() || !Number.isFinite(Number(String(r[3]).replace(/,/g, ""))) || !Array.isArray(aliases) || aliases.some((v) => typeof v !== "string")) throw new Error(`ข้อมูลบัญชีปิดไม่ครบ แถว ${place} กรุณาตรวจแท็บบัญชีปิดใช้งาน`);
    const reopenedOn = String(r[7] ?? "").trim(), restoredName = String(r[8] ?? "").trim();
    if ((reopenedOn || restoredName) && (!/^\d{2}\/\d{2}\/\d{2}$/.test(reopenedOn) || dateKey(reopenedOn) < dateKey(a.closedOn) || !/\d{6,20}$/.test(restoredName))) throw new Error(`ข้อมูลวันที่นำบัญชีกลับไม่ถูกต้อง แถว ${place}`);
    const account = { ...a, aliases: aliases as string[], ...(reopenedOn ? { reopenedOn, restoredName } : {}) };
    const key = closedPeriodKey(account);
    const previous = found.get(key);
    if (previous && JSON.stringify(previous) !== JSON.stringify(account)) throw new Error("ข้อมูลบัญชีปิดซ้ำและมียอดขัดแย้งกัน");
    found.set(key, account);
  }
  const owners = new Map<string, string>();
  for (const a of found.values()) for (const name of [a.name, ...a.aliases]) {
    const key = `${a.bank}|${name.trim()}`, owner = identityKey(a);
    if (owners.has(key) && owners.get(key) !== owner) throw new Error("ชื่อบัญชีปิดตรงกับหลายบัญชี กรุณาตรวจสอบ");
    owners.set(key, owner);
  }
  const periods = new Map<string, ClosedAccount[]>();
  for (const a of found.values()) periods.set(identityKey(a), [...(periods.get(identityKey(a)) ?? []), a]);
  for (const group of periods.values()) {
    group.sort((a, b) => dateKey(a.closedOn).localeCompare(dateKey(b.closedOn)));
    for (let i = 1; i < group.length; i++) {
      const prev = group[i - 1]!, next = group[i]!;
      if (!prev.reopenedOn || dateKey(prev.reopenedOn) > dateKey(next.closedOn) || prev.closedOn === next.closedOn) throw new Error("ช่วงปิดใช้งานบัญชีซ้อนกัน กรุณาตรวจทะเบียน");
    }
  }
  return [...found.values()];
}

export const closedOnDay = (accounts: ClosedAccount[], day: string) => accounts.filter((a) => dateKey(day) >= dateKey(a.closedOn) && (!a.reopenedOn || dateKey(day) < dateKey(a.reopenedOn)));
export function isClosedAccount(name: string, bank: string, closed: ClosedAccount[]) {
  const number = name.match(/(\d{6,20})\s*$/)?.[1];
  return closed.some((a) => a.bank === normalizeBank(bank) && ((!!a.number && !!number && a.number === number) || [a.name, ...a.aliases, a.restoredName].includes(name.trim())));
}

/** Remove sheet rows before adding frozen closing balances, even if a legacy alias remains. */
export function closedDailySummary<T extends { values: string[] }>(headers: { column: string | undefined }[], rows: T[], all: ClosedAccount[], day: string) {
  const closed = closedOnDay(all, day);
  const activeRows = rows.filter((r) => !isClosedAccount(r.values[0] ?? "", r.values[1] ?? "", closed));
  const idx = headers.findIndex((h) => h.column === "AF");
  const activeNet = Math.round(activeRows.reduce((n, r) => n + toNum(r.values[idx]), 0) * 100) / 100;
  const closedNet = closed.reduce((n, a) => n + Math.round(a.net * 100), 0) / 100;
  return { activeRows, closed, activeNet, closedNet, totalNet: Math.round((activeNet + closedNet) * 100) / 100 };
}
