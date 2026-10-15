// Pure, browser-safe helpers: date tab names, account matching, command parsing.

export type MasterAccount = {
  row: number; // sheet row in column U
  name: string; // e.g. "สุกัญญา KBANK 2211233640"
  bank: string;
  number: string;
  code?: string | undefined; // 4-digit code from "Slip Account Mapping"
  carry: number;
  received: number;
  cashIn: number;
  moved: number;
  withdrawn: number;
  fee: number;
  outstanding: number;
  deposits: string;
  withdrawals: string;
  net: number;
  status: string;
  group: string;
};

export type LedgerTx = {
  row: number;
  author: string;
  time: string;
  note: string;
  from: string;
  fromType: string;
  out: string;
  to: string;
  toType: string;
  in: string;
  fee: string;
  status: string;
};

/** Daily tabs are named วว/ดด/ปป (legacy ววดดปป also accepted). */
export const dg = (t: string) => t.replace(/\//g, "");
export const isDailyTab = (t: string) => /^\d{2}\/?\d{2}\/?\d{2}$/.test(t);

/** Bangkok date → วว/ดด/ปป (Buddhist year, last 2 digits). */
export function tabNameFor(date: Date = new Date()): string {
  const p = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(date);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  const be = (Number(g("year")) + 543) % 100;
  return `${g("day")}/${g("month")}/${String(be).padStart(2, "0")}`;
}

export function bangkokTime(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Bangkok",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export const toNum = (v: unknown) => {
  const n = Number(String(v ?? "").replace(/[,\s฿]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

const BANK_ALIASES: Record<string, string[]> = {
  KBANK: ["KBANK", "กสิกร", "KASIKORN", "K PLUS", "K+"],
  SCB: ["SCB", "ไทยพาณิชย์", "SIAM COMMERCIAL"],
  KTB: ["KTB", "กรุงไทย", "KRUNGTHAI", "KRUNG THAI"],
  BBL: ["BBL", "กรุงเทพ", "BANGKOK BANK"],
  GSB: ["GSB", "ออมสิน", "MYMO"],
  TTB: ["TTB", "ทหารไทย", "ธนชาต", "TMB"],
  BAY: ["BAY", "กรุงศรี", "KRUNGSRI"],
  PROMPTPAY: ["PROMPTPAY", "พร้อมเพย์"],
};

export function normalizeBank(s: string | null | undefined): string {
  const u = (s ?? "").toUpperCase();
  for (const [k, list] of Object.entries(BANK_ALIASES)) if (list.some((a) => u.includes(a.toUpperCase()))) return k;
  return u.trim();
}

/**
 * The 4 digits shown on a slip for an account. Depends on the bank that ISSUED the slip
 * (the sender's bank): KBANK (K PLUS) masks every 10-digit account as xxx-x-x####-x (digits 6–9),
 * SCB/KTB and others show the last 4. `issuer` defaults to the account's own bank.
 */
export function slipKeyFor(bank: string, number: string, issuer?: string | null): string {
  const d = number.replace(/\D/g, "");
  if (d.length < 4) return "";
  if (normalizeBank(issuer || bank) === "KBANK" && d.length === 10) return d.slice(5, 9);
  return d.slice(-4);
}

/**
 * Match an account seen on a slip (possibly masked, e.g. "xxx-x-x3364-x") to a master account.
 * `issuer` = the sender's bank (decides the mask format for both sides of the slip).
 */
export function matchAccount(
  accounts: MasterAccount[],
  input: { number?: string | null; name?: string | null; bank?: string | null; issuer?: string | null },
): MasterAccount | null {
  const raw = (input.number ?? "").replace(/[^0-9xX*]/g, "");
  const digits = raw.replace(/[^0-9]/g, "");
  const bank = normalizeBank(input.bank);
  const issuer = input.issuer ? normalizeBank(input.issuer) : bank;
  const sameBank = (a: MasterAccount) => !bank || bank === "PROMPTPAY" || a.bank === bank;

  if (digits.length >= 10) {
    const hit = accounts.find((a) => a.number === digits);
    if (hit) return hit;
  }
  // visible digit runs on masked numbers
  const runs = raw.split(/[xX*]+/).filter((r) => r.length >= 4);
  for (const run of runs) {
    if (run.length === 4) {
      const byIssuer = accounts.filter((a) => sameBank(a) && slipKeyFor(a.bank, a.number, issuer) === run);
      if (byIssuer.length === 1) return byIssuer[0] ?? null;
      const byKey = accounts.filter((a) => sameBank(a) && a.code === run);
      if (byKey.length === 1) return byKey[0] ?? null;
    }
    const byCode = accounts.filter((a) => a.code && run.includes(a.code) && sameBank(a));
    if (byCode.length === 1) return byCode[0] ?? null;
    const byNum = accounts.filter((a) => a.number.includes(run) && sameBank(a));
    if (byNum.length === 1) return byNum[0] ?? null;
  }
  if (digits.length === 4) {
    const c = accounts.filter((a) => a.code === digits);
    if (c.length === 1) return c[0] ?? null;
  }
  const first = (input.name ?? "")
    .replace(/^(นาย|นางสาว|นาง|น\.ส\.|MR\.?|MRS\.?|MS\.?)\s*/i, "")
    .trim()
    .split(/\s+/)[0];
  if (first && first.length >= 2) {
    const n = accounts.filter((a) => a.name.startsWith(first) && sameBank(a));
    if (n.length === 1) return n[0] ?? null;
  }
  return null;
}

/** Resolve a 4-digit code: mapping code first, else unique last-4 of account number. */
export function resolveCode(accounts: MasterAccount[], code: string): MasterAccount | null {
  const c = accounts.filter((a) => a.code === code);
  if (c.length === 1) return c[0] ?? null;
  const l = accounts.filter((a) => a.number.endsWith(code));
  return l.length === 1 ? (l[0] ?? null) : null;
}

export type ParsedCommand =
  | { kind: "withdraw"; row: number; time?: string | undefined; amount: number; fee?: number | undefined }
  | { kind: "transfer"; fromCode: string; toCode: string; time?: string | undefined; amount: number }
  | { kind: "error"; message: string };

const timeOf = (t?: string) => {
  if (!t) return undefined;
  const m = t.match(/^(\d{1,2})[.:](\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${(m[1] ?? "").padStart(2, "0")}:${m[2]}`;
};

/**
 * `U34 02.54 1000 [fee]`  → กดเงิน 1,000 จากบัญชีแถว U34 เวลา 02:54 (ค่าธรรมเนียมไม่บังคับ)
 * `U34 1000 [fee]`        → ไม่ระบุเวลา (ใช้เวลาปัจจุบัน)
 * `3955 10000 0992 [hh.mm]` → ย้ายเงิน 10,000 จากรหัส 3955 ไป 0992
 */
export function parseCommand(input: string): ParsedCommand {
  const parts = input.trim().split(/\s+/).filter(Boolean);
  const P = (i: number) => parts[i] ?? "";
  if (!parts.length) return { kind: "error", message: "กรุณาพิมพ์คำสั่ง" };
  const u = P(0).match(/^[Uu](\d+)$/);
  if (u) {
    const rest = parts.slice(1);
    if (!rest.length || rest.length > 3) return { kind: "error", message: "รูปแบบ: U34 02.54 1000 [ค่าธรรมเนียม]" };
    let time: string | undefined;
    if (/[.:]/.test(rest[0] ?? "") && rest.length >= 2) {
      const t = timeOf(rest.shift());
      if (t === null) return { kind: "error", message: "รูปแบบเวลาไม่ถูกต้อง (เช่น 02.54)" };
      time = t;
    }
    if (rest.length > 2) return { kind: "error", message: "รูปแบบ: U34 02.54 1000 [ค่าธรรมเนียม]" };
    const amount = toNum(rest[0]);
    if (amount <= 0) return { kind: "error", message: "จำนวนเงินไม่ถูกต้อง" };
    let fee: number | undefined;
    if (rest[1] !== undefined) {
      fee = Math.abs(toNum(rest[1]));
      if (!fee && !/^0+(\.0+)?$/.test(rest[1])) return { kind: "error", message: "ค่าธรรมเนียมไม่ถูกต้อง" };
    }
    return { kind: "withdraw", row: Number(u[1]), time, amount, ...(fee ? { fee } : {}) };
  }
  if (parts.length >= 3 && /^\d{4}$/.test(P(0)) && /^\d{4}$/.test(P(2))) {
    const amount = toNum(P(1));
    if (amount <= 0) return { kind: "error", message: "จำนวนเงินไม่ถูกต้อง" };
    const t = timeOf(parts[3]);
    if (t === null) return { kind: "error", message: "รูปแบบเวลาไม่ถูกต้อง" };
    return { kind: "transfer", fromCode: P(0), toCode: P(2), amount, time: t };
  }
  return { kind: "error", message: "ไม่รู้จักคำสั่ง — ใช้ U34 02.54 1000 หรือ 3955 10000 0992" };
}

export const fmtBaht = (n: number) =>
  n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Latest daily tab (ววดดปป) strictly before `today`, or null. */
export function previousDailyTab(tabs: string[], today: string): string | null {
  const key = (x: string) => { const t = dg(x); return t.slice(4, 6) + t.slice(2, 4) + t.slice(0, 2); };
  const k = key(today);
  const prev = tabs.filter((t) => isDailyTab(t) && key(t) < k).sort((a, b) => key(b).localeCompare(key(a)));
  return prev[0] ?? null;
}

/** Daily tab name for the day after the latest existing daily tab (or tomorrow of `today` if none). */
export function nextDailyTab(tabs: string[], today: string): string {
  const key = (x: string) => { const t = dg(x); return t.slice(4, 6) + t.slice(2, 4) + t.slice(0, 2); };
  const latest0 = tabs.filter(isDailyTab).sort((a, b) => key(b).localeCompare(key(a)))[0] ?? today;
  const latest = dg(latest0);
  const d = new Date(Date.UTC(2000 + Number(latest.slice(4, 6)) - 543 + 500, Number(latest.slice(2, 4)) - 1, Number(latest.slice(0, 2)) + 1, 5));
  return tabNameFor(d);
}
