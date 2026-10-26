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
