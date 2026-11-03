import { z } from "zod";
import * as s from "./sheets.server";
import { isDailyTab } from "./ledger";

const amount = z.number().finite().min(0).max(1_000_000_000)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 0.0001, "ระบุทศนิยมไม่เกิน 2 ตำแหน่ง");
export const accountTotalsInput = z.object({
  tab: z.string().max(20).refine(isDailyTab, "วันที่ไม่ถูกต้อง"),
  row: z.number().int().min(2).max(534),
  name: z.string().min(1).max(200),
  expectDeposit: z.string().max(100), expectWithdraw: z.string().max(100),
  deposit: amount, withdraw: amount,
});

export async function updateAccountTotals(input: z.infer<typeof accountTotalsInput>) {
  const i = accountTotalsInput.parse(input);
  return s.serialize(async () => {
    if (!(await s.listTabs()).some((t) => t.title === i.tab)) throw new Error("ไม่พบวันที่ที่เลือก");
    const range = s.rng(i.tab, `U${i.row}:AE${i.row}`);
    const [rows = []] = await s.batchGet([range], true);
    const current = rows[0] ?? [];
    if (current[0] !== i.name || (current[9] ?? "") !== i.expectDeposit || (current[10] ?? "") !== i.expectWithdraw)
      throw new Error("บัญชีหรือยอดเปลี่ยนแล้ว กรุณารีเฟรชและเปิดแก้ไขใหม่");
    await s.sheetsFetch("/values:batchUpdate", { method: "POST", body: JSON.stringify({
      valueInputOption: "RAW", data: [{ range: `'${i.tab}'!AD${i.row}:AE${i.row}`, values: [[i.deposit, -i.withdraw]] }],
    }) });
    return { tab: i.tab, row: i.row };
  });
}
