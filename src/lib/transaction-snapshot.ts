import { z } from "zod";
import type { LedgerTx } from "./ledger";

const columns = [0, 1, 2, 3, 4, 6, 7, 8, 10, 11] as const;
/** Compare stored transaction fields only; J is a computed array-formula output. */
export const transactionSnapshotSchema = z
  .string()
  .max(20_000)
  .refine((s) => {
    try {
      const v = JSON.parse(s);
      return (
        Array.isArray(v) && v.length === columns.length && v.every((x) => typeof x === "string")
      );
    } catch {
      return false;
    }
  }, "กรุณาโหลดหน้าใหม่ก่อนแก้ไข/ลบ");
export const transactionRef = {
  tab: z.string().regex(/^\d{2}\/?\d{2}\/?\d{2}$/),
  row: z.number().int().min(2).max(800),
  expect: transactionSnapshotSchema,
};
export const transactionRowSnapshot = (r: unknown[]) =>
  JSON.stringify(columns.map((c) => String(r[c] ?? "")));
export const transactionSnapshot = (t: LedgerTx) =>
  JSON.stringify([
    t.author,
    t.time,
    t.note,
    t.from,
    t.fromType,
    t.out,
    t.to,
    t.toType,
    t.fee,
    t.status,
  ]);
