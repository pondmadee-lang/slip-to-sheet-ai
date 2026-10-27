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

export const accountEditInput = accountInput
  .extend({
    oldName: z.string().min(1).max(200),
    dailyLimit: z.number().finite().positive().max(1_000_000_000).optional(),
  })
  .refine((v) => v.dailyLimit === undefined || /^\d{6,20}$/.test(v.number.replace(/[\s-]/g, "")), {
    message: "กรุณาระบุเลขบัญชีก่อนกำหนดวงเงิน",
    path: ["number"],
  });
