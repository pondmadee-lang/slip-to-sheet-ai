import { z } from "zod";

export function bangkokDay(now = new Date()): string {
  return new Date(now.getTime() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function validDay(day: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

/** Runner writes slash-form tabs only; never silently map a legacy tab to another sheet. */
export function withdrawalDay(tab: string, now = new Date()): string {
  const match = /^(\d{2})\/(\d{2})\/(\d{2})$/.exec(tab);
  if (!match) throw new Error("ชื่อแท็บวันที่ไม่ถูกต้อง");
  const day = `${2500 + Number(match[3]) - 543}-${match[2]}-${match[1]}`;
  if (!validDay(day) || day < "2000-01-01" || day > bangkokDay(now)) throw new Error("วันที่ไม่ถูกต้อง หรือเป็นวันอนาคต (กรุงเทพฯ)");
  return day;
}

export const withdrawalInput = z.object({ tab: z.string().max(8).refine((tab) => {
  try { withdrawalDay(tab); return true; } catch { return false; }
}, "วันที่ไม่ถูกต้อง หรือเป็นวันอนาคต") });
export const withdrawalStatusInput = withdrawalInput.extend({ id: z.string().uuid() });
export const MAX_CCPAY_CSV_BYTES = 128 * 1024;
export const ccpayCsvImportInput = withdrawalInput.extend({
  csv: z.string().min(1).max(MAX_CCPAY_CSV_BYTES).refine((csv) => new TextEncoder().encode(csv).length <= MAX_CCPAY_CSV_BYTES),
});
const daySchema = z.string().refine(validDay);
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const DEPOSIT_PENDING_MESSAGE = "ยังตรวจสอบยอดฝากจาก WingClub ไม่สำเร็จ จึงไม่เขียนคอลัมน์ AD กรุณาตรวจ session และ log ในเครื่อง";
export const DEPOSIT_VERIFIED_MESSAGE = "ดึงและตรวจสอบยอดฝากจาก WingClub แล้ว แต่ยังไม่เขียนคอลัมน์ AD จนกว่าจะยืนยันผล dry-run";
export const withdrawalResult = z.object({
  matchedAccounts: count,
  changedAccounts: count,
  totalAmount: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
  otherSheetAccountsNotInCcpay: count,
  tabName: z.string().max(8),
}).refine((r) => r.changedAccounts <= r.matchedAccounts);
const identity = { id: z.string().uuid(), day: daySchema };
const kind = z.enum(["withdraw", "both"]);
const pendingDeposit = z.object({ status: z.literal("pending"), message: z.literal(DEPOSIT_PENDING_MESSAGE) });
const verifiedDeposit = z.object({
  status: z.literal("verified"), message: z.literal(DEPOSIT_VERIFIED_MESSAGE),
  matchedAccounts: count, changedAccounts: count,
  totalAmount: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
  matchedAmount: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
  normalTransactionCount: count, unmatchedSourceAccounts: count,
  otherSheetAccountsWithoutDeposits: count, nameMismatchAccounts: count,
  unmappedBankDirectoryAccounts: count, floatingCount: count,
  floatingAmount: z.number().finite().nonnegative().max(Number.MAX_SAFE_INTEGER),
  anomalousRows: count, excludedBonusRows: count, excludedOutsideDayRows: count,
}).refine((r) => r.changedAccounts <= r.matchedAccounts && r.nameMismatchAccounts <= r.matchedAccounts && r.matchedAmount <= r.totalAmount + 0.001);
const successfulDeposit = z.object({ status: z.literal("success") });
const combinedResult = z.object({
  kind: z.literal("both"),
  tabName: z.string().max(8),
  withdrawal: withdrawalResult,
});
export const withdrawalStarted = z.object({ ...identity, kind, status: z.literal("running") });
const successfulJob = z.object({
  ...identity,
  kind,
  status: z.literal("success"),
  result: z.union([withdrawalResult, combinedResult.extend({ deposit: successfulDeposit })]),
}).superRefine((job, ctx) => {
  if ((job.kind === "both") !== ("withdrawal" in job.result)) {
    ctx.addIssue({ code: "custom", message: "Job kind and result shape must match" });
  }
});
export const withdrawalJob = z.discriminatedUnion("status", [
  withdrawalStarted,
  successfulJob,
  z.object({
    ...identity,
    kind: z.literal("both"),
    status: z.literal("partial"),
    result: combinedResult.extend({ deposit: z.union([pendingDeposit, verifiedDeposit]) }),
  }),
  // Deliberately discard upstream error strings: even a purported safe message may contain credentials.
  z.object({ ...identity, kind, status: z.literal("error") }),
]);
export type WithdrawalJob = z.infer<typeof withdrawalJob>;
export type WithdrawalResult = z.infer<typeof withdrawalResult>;
export const WITHDRAWAL_UNCERTAIN = "ยังยืนยันผลไม่ได้ งานอาจยังทำงานอยู่ กรุณาตรวจ runner และชีตก่อนเริ่มใหม่ ระบบจะไม่ลองซ้ำอัตโนมัติ";