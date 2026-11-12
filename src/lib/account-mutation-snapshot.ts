import { z } from "zod";

const snapshotShape = z.object({
  day: z.string().regex(/^\d{2}\/\d{2}\/\d{2}$/),
  source: z.string().min(1).max(60),
  row: z.number().int().min(2).max(534),
  values: z.array(z.string()).length(14),
});
export const accountMutationSnapshotSchema = z
  .string()
  .max(20_000)
  .refine((value) => {
    try {
      return snapshotShape.safeParse(JSON.parse(value)).success;
    } catch {
      return false;
    }
  }, "กรุณาโหลดหน้าบัญชีใหม่ก่อนแก้ไข/ลบ");
export const parseAccountMutationSnapshot = (value: string) =>
  snapshotShape.parse(JSON.parse(accountMutationSnapshotSchema.parse(value)));
export const accountRowValues = (row: unknown[]) =>
  Array.from({ length: 14 }, (_, i) => String(row[i] ?? ""));
export const accountMutationSnapshot = (
  day: string,
  source: string,
  row: number,
  values: unknown[],
) => JSON.stringify({ day, source, row, values: accountRowValues(values) });
