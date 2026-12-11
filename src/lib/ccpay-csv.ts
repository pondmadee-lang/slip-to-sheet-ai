// Pure CCPay daily-close CSV rules (ported from tools/withdrawal-runner): parse the account table and
// plan matched-only AE writes. No I/O here so the web import and its tests share one definition.
export const MAX_CCPAY_CSV_BYTES = 128 * 1024;
export const CCPAY_WITHDRAWAL_ACCOUNTS = 28;
export const ACCOUNT_HEADER = "ชื่อบัญชี";
export const WITHDRAW_HEADER = "รายการถอน";

export type CcpayAccount = { accountName: string; accountNumber: string; amount: number };
export type AeUpdate = { row: number; label: string; accountNumber: string; amount: number; previous: string; changed: boolean };

/** Thrown for a definite problem found before anything is written. */
export class CcpayRejected extends Error {}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n") { row.push(field.replace(/\r$/, "")); rows.push(row); row = []; field = ""; }
    else field += c;
  }
  if (field || row.length) { row.push(field.replace(/\r$/, "")); rows.push(row); }
  return rows;
}

export function normalizeAccountNumber(value: unknown): string {
  const groups = String(value ?? "").match(/\d[\d\s-]{8,}\d/g) ?? [];
  return groups.length ? groups.at(-1)!.replace(/\D/g, "") : "";
}

export function sheetAccountName(value: unknown): string {
  if (!normalizeAccountNumber(value)) return "";
  const raw = String(value ?? "");
  const match = raw.match(/\d[\d\s-]{8,}\d/g)?.at(-1) ?? "";
  return raw.slice(0, raw.lastIndexOf(match)).replace(/\b[A-Z]{2,6}\b\s*$/, "").trim();
}

const normalizeName = (value: string) => value
  .replace(/^(นางสาว|นาง|นาย|เด็กชาย|เด็กหญิง|ด\.ช\.|ด\.ญ\.)\s*/, "")
  .replace(/[\s._-]/g, "")
  .toLocaleLowerCase("th-TH");

export function namesMatch(sheetName: string, ccpayName: string): boolean {
  const a = normalizeName(sheetName);
  const b = normalizeName(ccpayName);
  return a.length >= 3 && b.length >= 3 && (a.startsWith(b) || b.startsWith(a));
}

const HEADERS = ["บัญชี", "เลขบัญชี", "ธนาคาร", "ประเภท", "ยอดต้นวัน", "ลูกค้าฝาก", "ฝากผ่าน GW", "แอดมินเติม", "บอทโอน", "บอทโอนเศษ", "แอดมินถอน", "ค่าธรรมเนียม", "ค่าธรรมเนียมธนาคาร", "ยอดปลายวัน", "ยอดในระบบตอนนี้"];
const BAD_CSV = "ไฟล์ไม่ใช่สรุปปิดรอบ CCPay ที่ถูกต้อง";

/** Parse only the dated daily-close account table (column บอทโอน of withdrawal accounts). */
export function parseCcpayDailyCloseCsv(csv: string, day: string): CcpayAccount[] {
  if (!csv.trim() || new TextEncoder().encode(csv).length > MAX_CCPAY_CSV_BYTES || /[\u0000-\u0008\u000b\u000c\u000e-\u001f�]/u.test(csv)) throw new CcpayRejected(`${BAD_CSV} (ไฟล์ว่าง ใหญ่เกิน 128 KB หรือไม่ใช่ UTF-8)`);
  const rows = parseCsv(csv.replace(/^\uFEFF/, ""));
  if (rows[0]?.length !== 2 || rows[0][0] !== "สรุปวัน" || rows[0][1] !== day) throw new CcpayRejected(`วันที่ในไฟล์ไม่ตรงกับแท็บที่เลือก (${day})`);
  const sections = rows.flatMap((row, i) => row.length === 1 && row[0] === "ยอดรายบัญชีของเรา" ? [i] : []);
  if (sections.length !== 1) throw new CcpayRejected(`${BAD_CSV}: ไม่พบตาราง "ยอดรายบัญชีของเรา"`);
  const header = rows[sections[0]! + 1];
  if (header?.length !== HEADERS.length || !HEADERS.every((label, i) => header[i] === label)) throw new CcpayRejected(`${BAD_CSV}: หัวคอลัมน์ไม่ตรงรูปแบบ`);
  const seen = new Set<string>();
  const accounts: CcpayAccount[] = [];
  let totalCents = 0;
  let i = sections[0]! + 2;
  for (; i < rows.length; i++) {
    const row = rows[i]!;
    if (row.length === 1 && row[0] === "") break;
    const accountName = row[0]?.trim() ?? "";
    const rawNumber = row[1]?.trim() ?? "";
    const accountNumber = normalizeAccountNumber(rawNumber);
    const amount = row[8]?.trim() ?? "";
    if (row.length !== HEADERS.length || row[3]?.trim() !== "ถอน" || !accountName || !/^[\d -]+$/.test(rawNumber) || !accountNumber || seen.has(accountNumber)
      || !/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(amount)) throw new CcpayRejected(`${BAD_CSV}: แถวที่ ${i + 1} ผิดรูปแบบหรือบัญชีซ้ำ`);
    const [whole = "0", fraction = ""] = amount.replaceAll(",", "").split(".");
    const cents = Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
    totalCents += cents;
    if (!Number.isSafeInteger(totalCents) || accounts.length >= 1000) throw new CcpayRejected(`${BAD_CSV}: ยอดเกินขอบเขต`);
    seen.add(accountNumber);
    accounts.push({ accountName, accountNumber, amount: cents / 100 });
  }
  if (!accounts.length || i >= rows.length || rows.slice(i + 1).some((row) => row.length === HEADERS.length)) throw new CcpayRejected(`${BAD_CSV}: ตารางบัญชีว่างหรือไม่ครบ`);
  if (accounts.length !== CCPAY_WITHDRAWAL_ACCOUNTS) throw new CcpayRejected(`ไฟล์มีบัญชีถอน ${accounts.length} บัญชี ต้องมี ${CCPAY_WITHDRAWAL_ACCOUNTS} บัญชี`);
  return accounts;
}

const numeric = (value: string) => Number(value.replace(/,/g, ""));

/**
 * Match every CCPay account to exactly one daily U row by full account number and name, and plan
 * negative AE values. `u` and `ae` are columns U and AE starting at row 1 (the header row).
 */
export function planAeUpdates(accounts: CcpayAccount[], u: string[], ae: string[]): AeUpdate[] {
  if (u[0]?.trim() !== ACCOUNT_HEADER) throw new CcpayRejected(`หัวคอลัมน์ U ของแท็บไม่ใช่ "${ACCOUNT_HEADER}"`);
  if (ae[0]?.trim() !== WITHDRAW_HEADER) throw new CcpayRejected(`หัวคอลัมน์ AE ของแท็บไม่ใช่ "${WITHDRAW_HEADER}"`);
  const source = new Map(accounts.map((a) => [a.accountNumber, a]));
  const seen = new Set<string>();
  const updates: AeUpdate[] = [];
  for (let i = 1; i < u.length; i++) {
    const label = u[i]?.trim() ?? "";
    const number = normalizeAccountNumber(label);
    if (!number) continue;
    if (seen.has(number)) throw new CcpayRejected(`เลขบัญชี ${number} ซ้ำในคอลัมน์ U (แถว ${i + 1})`);
    seen.add(number);
    const account = source.get(number);
    if (!account) continue;
    const sheetName = sheetAccountName(label);
    if (!namesMatch(sheetName, account.accountName)) throw new CcpayRejected(`ชื่อไม่ตรงที่แถว ${i + 1} (${number}): ชีต "${sheetName}" / CCPay "${account.accountName}"`);
    const amount = account.amount === 0 ? 0 : -account.amount;
    const previous = String(ae[i] ?? "").trim();
    const before = numeric(previous);
    updates.push({ row: i + 1, label, accountNumber: number, amount, previous,
      changed: previous === "" || !Number.isFinite(before) || Math.abs(before - amount) > 0.001 });
  }
  const missing = accounts.filter((a) => !updates.some((u) => u.accountNumber === a.accountNumber));
  if (missing.length) throw new CcpayRejected(`ไม่พบบัญชีในคอลัมน์ U: ${missing.map((a) => `${a.accountName} ${a.accountNumber}`).join(", ")}`);
  return updates;
}
