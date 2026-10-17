import { z } from "zod";

export const pendingAmountSchema = z.number().finite().min(-100_000_000).max(100_000_000).refine((n) => n !== 0, "ยอดคงค้างต้องไม่เป็นศูนย์");
export const FLOATING_DEPOSIT = "ฝากลอย";
/** Column P marker for floating deposits: matches no master account, so no account balance changes. */
export const FLOATING_ACCOUNT = "ฝากลอย";

export type PendingEntry = { author: string; time: string; account: string; type: string; detail: string; amount: number };

/** N–S values preserve the signed amount for both creation and editing. */
export function pendingValues(entry: PendingEntry): (string | number)[] {
  const amount = pendingAmountSchema.parse(entry.amount);
  const floating = entry.type.trim() === FLOATING_DEPOSIT;
  const cut = entry.type.trim() === CREDIT_CUT;
  if (floating && amount <= 0) throw new Error("ยอดฝากลอยต้องเป็นบวก");
  if (cut && amount <= 0) throw new Error("ยอดตัดเครดิตต้องเป็นบวก");
  return [entry.author, entry.time, cut ? CREDIT_CUT : floating ? FLOATING_ACCOUNT : entry.account, entry.type.trim() || "อื่นๆ", entry.detail, amount];
}

/** Imported credit-cut withdrawals: one N–S row per day (type and P both this marker) so no account balance changes. */
export const CREDIT_CUT = "ตัดเครดิต";
/** Imported replacement/clear must never touch hand-entered credit cuts. */
export const isImportedCreditCut = (row: unknown[]) => String(row[0] ?? "") === "นำเข้า" && String(row[2] ?? "").trim() === CREDIT_CUT && String(row[3] ?? "").trim() === CREDIT_CUT && String(row[4] ?? "") === "จากรายการถอน";
export const isImportedFloating = (row: unknown[]) => String(row[0] ?? "") === "นำเข้า" && String(row[2] ?? "").trim() === FLOATING_ACCOUNT && String(row[3] ?? "").trim() === FLOATING_DEPOSIT && String(row[4] ?? "") === "จากรายการเติมเงิน SOS";

/** Sum of N–S rows of one type (type in Q, amount in S). */
export function typeTotal(rows: { type: string; amount: unknown }[], type: string) {
  let total = 0, count = 0;
  for (const r of rows) {
    if (r.type.trim() !== type) continue;
    const n = Number(String(r.amount ?? "").replace(/[,\s฿]/g, ""));
    if (Number.isFinite(n)) { total += n; count++; }
  }
  return { total: Math.round(total * 100) / 100, count };
}
export const floatingTotal = (rows: { type: string; amount: unknown }[]) => typeTotal(rows, FLOATING_DEPOSIT);
export const creditCutTotal = (rows: { type: string; amount: unknown }[]) => typeTotal(rows, CREDIT_CUT);
