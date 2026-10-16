import { z } from "zod";

export const pendingAmountSchema = z.number().finite().min(-100_000_000).max(100_000_000).refine((n) => n !== 0, "ยอดคงค้างต้องไม่เป็นศูนย์");
export const FLOATING_DEPOSIT = "ฝากลอย";

export type PendingEntry = { author: string; time: string; account: string; type: string; detail: string; amount: number };

/** N–S values preserve the signed amount for both creation and editing. */
export function pendingValues(entry: PendingEntry): (string | number)[] {
  const amount = pendingAmountSchema.parse(entry.amount);
  if (entry.type.trim() === FLOATING_DEPOSIT && amount <= 0) throw new Error("ยอดฝากลอยต้องเป็นบวก");
  return [entry.author, entry.time, entry.account, entry.type.trim() || "อื่นๆ", entry.detail, amount];
}