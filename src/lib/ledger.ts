// Pure, browser-safe helpers: date tab names, account matching, command parsing.

export type MasterAccount = {
  mutationSnapshot?: string; // Snapshot at display time; absent old clients must refresh.
  limit?: number | null; // Global daily outgoing limit in baht; null means unconfigured.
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

export const BANK_ALIASES: Record<string, string[]> = {
  KBANK: ["KBANK", "กสิกร", "KASIKORN", "K PLUS", "K+"],
  SCB: ["SCB", "ไทยพาณิชย์", "SIAM COMMERCIAL"],
  KTB: ["KTB", "กรุงไทย", "KRUNGTHAI", "KRUNG THAI"],
  BBL: ["BBL", "กรุงเทพ", "BANGKOK BANK"],
  GSB: ["GSB", "ออมสิน", "MYMO"],
  TTB: ["TTB", "ทหารไทย", "ธนชาต", "TMB"],
  BAY: ["BAY", "กรุงศรี", "KRUNGSRI"],
  BAAC: ["BAAC", "ธ.ก.ส", "ธกส"],
  KKP: ["KKP", "เกียรตินาคิน", "KIATNAKIN"],
  CIMBT: ["CIMBT", "CIMB", "ซีไอเอ็มบี"],
  TISCO: ["TISCO", "ทิสโก้"],
  UOB: ["UOB", "ยูโอบี"],
  LHBANK: ["LHBANK", "LH BANK", "แลนด์ แอนด์ เฮ้าส์"],
  GHB: ["GHB", "อาคารสงเคราะห์", "ธอส"],
  TRUE: ["TRUEMONEY", "TRUE", "ทรูมันนี่"],
  PROMPTPAY: ["PROMPTPAY", "พร้อมเพย์"],
};

export function normalizeBank(s: string | null | undefined): string {
  const u = (s ?? "").toUpperCase();
  for (const [k, list] of Object.entries(BANK_ALIASES)) if (list.some((a) => u.includes(a.toUpperCase()))) return k;
  return u.trim();
}

/** Only explicit supported bank labels, never arbitrary caption instructions. */
export function captionBanks(caption: string): string[] {
  const labels: Record<string, string> = { SCB: "ไทยพาณิชย์", KBANK: "กสิกรไทย", KTB: "กรุงไทย", KKP: "เกียรตินาคิน", BBL: "กรุงเทพ", TTB: "ทีเอ็มบีธนชาต", UOB: "ยูโอบี", BAY: "กรุงศรี", GSB: "ออมสิน" };
  return Object.entries(labels).filter(([code, thai]) => new RegExp(`\\b${code}\\b`, "i").test(caption) || caption.includes(thai)).map(([code]) => code);
}

/** Balance screenshots are not slips: match visible positions, never slip-specific offsets. */
export function matchBalanceAccount(bank: string | null, printed: string | null, accounts: { name: string; bank: string; number: string }[]) {
  const mask = (printed ?? "").replace(/[\s-]/g, "").replace(/[xX*•●]/g, "?");
  if (!bank || !/^[\d?]+$/.test(mask) || mask.replace(/\?/g, "").length < 4) return null;
  const matches = accounts.filter((a) => {
    if (normalizeBank(a.bank) !== normalizeBank(bank)) return false;
    if (!mask.includes("?")) return mask.length >= 6 ? a.number === mask : a.number.endsWith(mask);
    return mask.length === a.number.length && [...mask].every((c, i) => c === "?" || c === a.number[i]);
  });
  return matches.length === 1 ? matches[0]! : null;
}

/** Explicit dates override the Telegram send time; Bangkok days close at 01:00. */
export function closingDate(caption: string, sentAt?: Date) {
  const dates = [...caption.matchAll(/\b(\d{2})\/(\d{2})\/(\d{4}|\d{2})\b/g)];
  if (dates.length === 0 && sentAt && Number.isFinite(sentAt.getTime())) {
    // Reject malformed date attempts rather than silently assigning another day.
    if (/\d\s*\/\s*\d/.test(caption) || /ปิดยอด\s*\d/.test(caption)) return null;
    return tabNameFor(new Date(sentAt.getTime() - 60 * 60 * 1000));
  }
  if (dates.length !== 1) return null;
  const [, dd, mm, yy] = dates[0]!;
  const year = Number(yy) < 100 ? 1957 + Number(yy) : Number(yy) > 2400 ? Number(yy) - 543 : Number(yy);
  const d = new Date(Date.UTC(year, Number(mm) - 1, Number(dd)));
  if (year < 2000 || year > 2099 || d.getUTCMonth() !== Number(mm) - 1 || d.getUTCDate() !== Number(dd)) return null;
  return `${dd}/${mm}/${String((year + 543) % 100).padStart(2, "0")}`;
}

export function balanceComparison(sheet: string, bank: number | null) {
  const clean = sheet.replace(/[,\s฿]/g, "");
  if (!clean || !/^-?\d+(\.\d+)?$/.test(clean) || bank === null || !Number.isFinite(bank))
    return { status: "unreadable" as const, difference: null };
  const difference = (Math.round(bank * 100) - Math.round(Number(clean) * 100)) / 100;
  return { status: difference === 0 ? "matched" as const : "mismatched" as const, difference };
}

/**
 * The 4 digits shown on a slip for an account, taken from the account's LAST 5 digits.
 * Depends on the bank that ISSUED the slip (sender's bank), for both sender and receiver:
 * KBANK (K PLUS) shows the first 4 of the last 5 (hides the final digit, xxx-x-x####-x);
 * SCB/KTB and others show the last 4. `issuer` defaults to the account's own bank.
 */
export function slipKeyFor(bank: string, number: string, issuer?: string | null): string {
  const d = number.replace(/\D/g, "");
  if (d.length < 4) return "";
  if (d.length === 4) return d;
  const last5 = d.slice(-5);
  return normalizeBank(issuer || bank) === "KBANK" ? last5.slice(0, 4) : last5.slice(1);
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
      // Bank on the slip narrows colliding keys; if the bank was misread (no hit), fall back to key alone.
      const keyHits = accounts.filter((a) => slipKeyFor(a.bank, a.number, issuer) === run);
      const byIssuer = keyHits.filter(sameBank);
      if (byIssuer.length === 1) return byIssuer[0] ?? null;
      if (byIssuer.length === 0 && keyHits.length === 1) return keyHits[0] ?? null;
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

/** Quick commands always use the account number's last 4 digits (any bank); mapping code is only a fallback. */
export function resolveCode(accounts: MasterAccount[], code: string): MasterAccount | null {
  const l = accounts.filter((a) => a.number.endsWith(code));
  if (l.length === 1) return l[0] ?? null;
  if (l.length > 1) return null;
  const c = accounts.filter((a) => a.code === code);
  return c.length === 1 ? (c[0] ?? null) : null;
}

export type ParsedCommand =
  | { kind: "withdraw"; row: number; time?: string | undefined; amount: number; fee?: number | undefined }
  | { kind: "withdrawCode"; code: string; time?: string | undefined; amount: number; fee?: number | undefined }
  | { kind: "transfer"; fromCode: string; toCode: string; time?: string | undefined; amount: number }
  | { kind: "pending"; author: string; code: string; detail: string; amount: number; time?: string | undefined }
  | { kind: "error"; message: string };

const timeOf = (t?: string) => {
  if (!t) return undefined;
  const m = t.match(/^(\d{1,2})[.:](\d{2})$/);
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  return `${(m[1] ?? "").padStart(2, "0")}:${m[2]}`;
};
const isTime = (t?: string) => !!t && /^\d{1,2}[.:]\d{2}$/.test(t) && timeOf(t) !== null;

/**
 * `W 3955 1000 [fee] [hh.mm]` → กดเงินจากบัญชี 4 ตัวท้าย 3955 (hh.mm = เวลา)
 * `-3955 0992 1000 [hh.mm]` / `3955 0992 1000` → ย้ายเงิน (ไม่ลงสลิป)
 * `N ปอน 0992 ซื้อผัดไท 200 [hh.mm]` → ค่าคงค้างลงช่อง N–S
 * Legacy: `U34 02.54 1000 [fee]`, `3955 10000 0992 [hh.mm]`
 */
export function parseCommand(input: string): ParsedCommand {
  const parts = input.trim().split(/\s+/).filter(Boolean);
  const P = (i: number) => parts[i] ?? "";
  if (!parts.length) return { kind: "error", message: "กรุณาพิมพ์คำสั่ง" };

  if (/^[Ww]$/.test(P(0))) {
    const code = P(1);
    if (!/^\d{4}$/.test(code)) return { kind: "error", message: "รูปแบบ: W 3955 1000 [ค่าธรรมเนียม] [เวลา]" };
    const amount = Math.abs(toNum(P(2)));
    if (!amount) return { kind: "error", message: "จำนวนเงินไม่ถูกต้อง" };
    const rest = parts.slice(3);
    if (rest.length > 2) return { kind: "error", message: "รูปแบบ: W 3955 1000 [ค่าธรรมเนียม] [เวลา]" };
    let time: string | undefined;
    let fee: number | undefined;
    const last = rest[rest.length - 1];
    if (isTime(last)) { time = timeOf(last) ?? undefined; rest.pop(); }
    if (rest.length > 1) return { kind: "error", message: "รูปแบบ: W 3955 1000 [ค่าธรรมเนียม] [เวลา]" };
    if (rest[0] !== undefined) {
      fee = Math.abs(toNum(rest[0]));
      if (!fee && !/^0+(\.0+)?$/.test(rest[0])) return { kind: "error", message: "ค่าธรรมเนียมไม่ถูกต้อง" };
    }
    return { kind: "withdrawCode", code, amount, time, ...(fee ? { fee } : {}) };
  }

  if (/^[Nn]$/.test(P(0))) {
    const rest = parts.slice(1);
    let time: string | undefined;
    if (isTime(rest[rest.length - 1])) time = timeOf(rest.pop()) ?? undefined;
    const amtTok = rest.pop();
    const amount = Math.abs(toNum(amtTok));
    const [author, code, ...detail] = rest;
    if (!author || !code || !/^\d{4}$/.test(code) || !detail.length || !amount)
      return { kind: "error", message: "รูปแบบ: N ปอน 0992 ซื้อผัดไท 200 [เวลา]" };
    return { kind: "pending", author, code, detail: detail.join(" "), amount, time };
  }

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

  // New transfer: [-]from to amount [time]
  const from = P(0).replace(/^-/, "");
  if (parts.length >= 3 && parts.length <= 4 && /^\d{4}$/.test(from) && /^\d{4}$/.test(P(1))) {
    const amount = Math.abs(toNum(P(2)));
    if (!amount) return { kind: "error", message: "จำนวนเงินไม่ถูกต้อง" };
    const t = timeOf(parts[3]);
    if (t === null) return { kind: "error", message: "รูปแบบเวลาไม่ถูกต้อง" };
    return { kind: "transfer", fromCode: from, toCode: P(1), amount, time: t };
  }
  // Legacy transfer: from amount to [time]
  if (parts.length >= 3 && /^\d{4}$/.test(P(0)) && /^\d{4}$/.test(P(2))) {
    const amount = toNum(P(1));
    if (amount <= 0) return { kind: "error", message: "จำนวนเงินไม่ถูกต้อง" };
    const t = timeOf(parts[3]);
    if (t === null) return { kind: "error", message: "รูปแบบเวลาไม่ถูกต้อง" };
    return { kind: "transfer", fromCode: P(0), toCode: P(2), amount, time: t };
  }
  return { kind: "error", message: "ไม่รู้จักคำสั่ง — ใช้ W 3955 1000 / -3955 0992 1000 / N ปอน 0992 ซื้อผัดไท 200" };
}

export const fmtBaht = (n: number) =>
  n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Money color by sign: positive green, negative red, zero/flat white. */
export const amtTone = (n: number) => (n > 0 ? "text-success" : n < 0 ? "text-destructive" : "text-foreground");

/** Parse a sheet-formatted amount string; null when not a plain number (blank, text, time). */
export const amtOf = (v: string): number | null =>
  /^-?[\d,]+(\.\d+)?$/.test(v.trim()) ? toNum(v) : null;

/**
 * Home-page search over one ledger row already loaded for the selected day.
 * A blank query matches every row. A row matches when any one field hits:
 * the REF token, a [bank] tag, from/to text, HH:MM or HH, an amount/fee magnitude, or the sheet row.
 */
export function matchesSlipQuery(tx: LedgerTx, query: string): boolean {
  const q = query.trim();
  if (!q) return true;
  const lower = q.toLowerCase();
  const ref = tx.note.match(/REF:(\S+)/i)?.[1]?.toLowerCase() ?? "";
  const refNeedle = lower.replace(/^ref:/, "");
  if (refNeedle && ref.includes(refNeedle)) return true;
  const bankNeedle = lower.replace(/^\[/, "").replace(/\]$/, "");
  if (bankNeedle && [...tx.note.matchAll(/\[([^\]]+)\]/g)].some((m) => m[1]?.toLowerCase().includes(bankNeedle))) return true;
  if (tx.from.toLowerCase().includes(lower) || tx.to.toLowerCase().includes(lower)) return true;
  const time = tx.time.trim();
  if (/^\d{2}:\d{2}$/.test(q) && time === q) return true;
  if (/^\d{2}$/.test(q) && time.startsWith(`${q}:`)) return true;
  const want = amtOf(q);
  if (want !== null && [tx.out, tx.in, tx.fee].some((v) => {
    const n = amtOf(v);
    return n !== null && Math.abs(Math.abs(n) - Math.abs(want)) < 0.005;
  })) return true;
  return /^\d+$/.test(q) && Number(q) === tx.row;
}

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

