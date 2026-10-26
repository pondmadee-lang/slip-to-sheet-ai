import { normalizeBank } from "./ledger";

export const ACCOUNT_LIMITS_TAB = "วงเงินบัญชี";
export type AccountLimitInput = {
  bank: string;
  number: string;
  units: number;
  displayName: string;
};
export const accountLimitKey = (bank: string, number: string) =>
  `${normalizeBank(bank)}:${number.replace(/[\s-]/g, "")}`;

/** Only explicit parenthesized amounts are limits; balances and trailing digits are not. */
export function parseAccountLimits(text: string) {
  let input: unknown;
  try {
    input = JSON.parse(text);
    if (typeof input === "string") input = JSON.parse(input);
  } catch {
    throw new Error("ข้อมูลวงเงินต้องเป็น JSON ที่ถูกต้อง");
  }
  const records = Array.isArray(input) ? input : (input as { data?: unknown } | null)?.data;
  if (!Array.isArray(records) || records.length > 500)
    throw new Error("ต้องมีรายการบัญชีใน data ไม่เกิน 500 รายการ");
  const entries: AccountLimitInput[] = [];
  const missing: { bank: string; number: string; displayName: string }[] = [];
  const seen = new Map<string, number>();
  for (const raw of records) {
    if (!raw || typeof raw !== "object") throw new Error("รูปแบบบัญชีไม่ถูกต้อง");
    const bank = normalizeBank(String(raw.bankname ?? ""));
    const number = String(raw.bankaccount ?? "").replace(/[\s-]/g, "");
    const displayName = String(raw.realname ?? "").trim();
    if (!bank || !/^\d{6,20}$/.test(number) || !displayName)
      throw new Error("แต่ละบัญชีต้องมีธนาคาร เลขบัญชี และชื่อ");
    const match = displayName.match(/\(\s*(\d+(?:\.\d+)?)\s*\)\s*$/);
    if (!match) {
      missing.push({ bank, number, displayName });
      continue;
    }
    const units = Number(match[1]);
    if (!(units > 0) || units > 100_000 || !Number.isSafeInteger(Math.round(units * 1_000_000)))
      throw new Error("วงเงินต้องมากกว่า 0 และไม่เกิน 100,000 หน่วย");
    const key = accountLimitKey(bank, number);
    if (seen.has(key)) {
      if (seen.get(key) !== units) throw new Error("เลขบัญชีเดียวกันมีวงเงินขัดแย้งกัน");
      continue;
    }
    seen.set(key, units);
    entries.push({
      bank,
      number,
      units,
      displayName: displayName.replace(/\s*\(\s*\d+(?:\.\d+)?\s*\)\s*$/, "").trim(),
    });
  }
  return { entries, missing };
}

export const limitBaht = (units: number) => Math.round(units * 10_000 * 100) / 100;

export function readAccountLimits(rows: string[][]) {
  const limits = new Map<string, number>();
  for (const row of rows) {
    const units = Number(row[2]);
    if (
      row[0] &&
      /^\d{6,20}$/.test(row[1] ?? "") &&
      Number.isFinite(units) &&
      units > 0 &&
      units <= 100_000
    )
      limits.set(accountLimitKey(row[0], row[1]!), limitBaht(units));
  }
  return limits;
}

export function accountLimitUsage(account: {
  moved: number;
  withdrawn: number;
  limit?: number | null;
}) {
  const used =
    Math.round((Math.max(0, -account.moved) + Math.max(0, -account.withdrawn)) * 100) / 100;
  const limit =
    account.limit != null && Number.isFinite(account.limit) && account.limit > 0
      ? account.limit
      : null;
  return {
    used,
    limit,
    remaining: limit === null ? null : Math.max(0, Math.round((limit - used) * 100) / 100),
    excess: limit === null ? 0 : Math.max(0, Math.round((used - limit) * 100) / 100),
    percent: limit === null ? 0 : Math.min(100, (used / limit) * 100),
  };
}

/** Highest utilization first, including ratios above 100%; unknown limits come last. */
export function compareAccountLimitUsage(
  a: { row: number; moved: number; withdrawn: number; limit?: number | null },
  b: { row: number; moved: number; withdrawn: number; limit?: number | null },
) {
  const x = accountLimitUsage(a);
  const y = accountLimitUsage(b);
  if (x.limit === null || y.limit === null)
    return x.limit === null && y.limit === null ? a.row - b.row : x.limit === null ? 1 : -1;
  return y.used / y.limit - x.used / x.limit || x.remaining! - y.remaining! || a.row - b.row;
}
