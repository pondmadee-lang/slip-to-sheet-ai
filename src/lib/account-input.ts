import { accountMutationSnapshotSchema } from "./account-mutation-snapshot";
import { z } from "zod";

/** Shared by the account form and its server validators. */
export const ACCOUNT_BANKS = [
  "KBANK",
  "SCB",
  "KTB",
  "BBL",
  "TTB",
  "BAY",
  "GSB",
  "BAAC",
  "KKP",
  "CIMBT",
  "TISCO",
  "UOB",
  "LHBANK",
  "GHB",
  "PROMPTPAY",
  "TRUE",
] as const;

export const accountInput = z.object({
  person: z.string().trim().min(1).max(80),
  bank: z.enum(ACCOUNT_BANKS),
  number: z
    .string()
    .max(20)
    .regex(/^[\d-\s]*$/),
});

export const restoreClosedInput = z.object({
  key: z.string().trim().min(1).max(250),
  closedOn: z.string().regex(/^\d{2}\/\d{2}\/\d{2}$/).optional(),
  number: z.string().trim().max(40).regex(/^[\d\s-]+$/, "กรุณากรอกเลขบัญชี").transform((v) => v.replace(/[\s-]/g, "")).pipe(z.string().regex(/^\d{6,20}$/, "เลขบัญชีต้องมี 6–20 หลัก")),
});

export const deactivateAccountInput = z.object({
  name: z.string().trim().min(1).max(200),
  bank: z.enum(ACCOUNT_BANKS),
  day: z.string().regex(/^\d{2}\/\d{2}\/\d{2}$/),
  expectedNet: z.number().finite(),
});

export const accountEditInput = accountInput
  .extend({
    oldName: z.string().min(1).max(200),
    snapshot: accountMutationSnapshotSchema,
    dailyLimit: z.number().finite().positive().max(1_000_000_000).optional(),
  })
  .refine((v) => v.dailyLimit === undefined || /^\d{6,20}$/.test(v.number.replace(/[\s-]/g, "")), {
    message: "กรุณาระบุเลขบัญชีก่อนกำหนดวงเงิน",
    path: ["number"],
  });

