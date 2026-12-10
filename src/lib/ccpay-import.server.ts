// CCPay CSV → daily AE import, done directly with the service account (no PC runner or tunnel).
// Writes only matched AE cells with fixed values, so repeating an import never double counts.
import * as s from "./sheets.server";
import { withdrawalDay } from "./withdrawal";
import { CcpayRejected, parseCcpayDailyCloseCsv, planAeUpdates } from "./ccpay-csv";

const LAST = 534;
const a1 = (tab: string, r: string) => `'${tab.replace(/'/g, "''")}'!${r}`;
const column = (grid: unknown[][]) => Array.from({ length: LAST }, (_, i) => String(grid[i]?.[0] ?? ""));

export type CcpayImportResult =
  | { status: "success"; tab: string; matchedAccounts: number; changedAccounts: number; totalAmount: number }
  | { status: "rejected"; reason: string };

export async function importCcpayCsv(input: { tab: string; csv: string }): Promise<CcpayImportResult> {
  const { tab, csv } = input;
  try {
    const accounts = parseCcpayDailyCloseCsv(csv, withdrawalDay(tab));
    return await s.serialize(async () => {
      if (!(await s.listTabs()).some((t) => t.title === tab)) throw new CcpayRejected(`ยังไม่มีแท็บ ${tab} ในชีต`);
      const read = async () => {
        const [u = [], ae = []] = await s.batchGet([s.rng(tab, `U1:U${LAST}`), s.rng(tab, `AE1:AE${LAST}`)], true, "UNFORMATTED_VALUE");
        return planAeUpdates(accounts, column(u), column(ae));
      };
      const plan = await read();
      const changed = plan.filter((p) => p.changed);
      if (changed.length) {
        await s.sheetsFetch(`/values:batchUpdate`, {
          method: "POST",
          body: JSON.stringify({ valueInputOption: "RAW", data: changed.map((p) => ({ range: a1(tab, `AE${p.row}`), values: [[p.amount]] })) }),
        });
        // Re-read: every matched row must still hold the same account and now the planned amount.
        const after = await read();
        const ok = after.length === plan.length && after.every((p, i) => p.row === plan[i]!.row && p.label === plan[i]!.label && !p.changed);
        if (!ok) throw new Error("ตรวจค่า AE หลังเขียนไม่ผ่าน กรุณาตรวจชีต แล้วนำเข้าใหม่ได้ (ค่าที่เขียนเป็นยอดคงที่ ไม่บวกซ้ำ)");
      }
      return {
        status: "success" as const, tab,
        matchedAccounts: plan.length,
        changedAccounts: changed.length,
        totalAmount: plan.reduce((sum, p) => sum - p.amount, 0),
      };
    });
  } catch (error) {
    if (error instanceof CcpayRejected) return { status: "rejected", reason: `${error.message} · ยังไม่ได้เขียนชีต` };
    throw error;
  }
}
