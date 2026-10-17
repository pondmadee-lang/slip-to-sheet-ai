import { z } from "zod";

export const pendingAmountSchema = z.number().finite().min(-100_000_000).max(100_000_000).refine((n) => n !== 0, "ยอดคงค้างต้องไม่เป็นศูนย์");
export const FLOATING_DEPOSIT = "ฝากลอย";
/** Column P marker for floating deposits: matches no master account, so no account balance changes. */
export const FLOATING_ACCOUNT = "ฝากลอย";
/** Credit cuts (ตัดเครดิต) from the withdraw page: column P marker matches no account, so no balance changes. */
export const CREDIT_CUT = "ตัดเครดิต";

export type PendingEntry = { author: string; time: string; account: string; type: string; detail: string; amount: number };

/** N–S values preserve the signed amount for both creation and editing. */
export function pendingValues(entry: PendingEntry): (string | number)[] {
  const amount = pendingAmountSchema.parse(entry.amount);
  const floating = entry.type.trim() === FLOATING_DEPOSIT;
  if (floating && amount <= 0) throw new Error("ยอดฝากลอยต้องเป็นบวก");
  return [entry.author, entry.time, floating ? FLOATING_ACCOUNT : entry.type.trim() === CREDIT_CUT ? CREDIT_CUT : entry.account, entry.type.trim() || "อื่นๆ", entry.detail, amount];
}

/** Sum of floating-deposit rows (type in Q, amount in S). */
export function floatingTotal(rows: { type: string; amount: unknown }[], kind: string = FLOATING_DEPOSIT) {
  let total = 0, count = 0;
  for (const r of rows) {
    if (r.type.trim() !== kind) continue;
    const n = Number(String(r.amount ?? "").replace(/[,\s฿]/g, ""));
    if (Number.isFinite(n)) { total += n; count++; }
  }
  return { total: Math.round(total * 100) / 100, count };
}

/** Day/month net including off-account items: floating deposits add, credit cuts subtract (stored as positive magnitudes). */
export function netWithExtras(net: number, floating: number, creditCut: number) {
  return Math.round((net + floating - Math.abs(creditCut)) * 100) / 100;
}
