// Pure data-quality checks for today's tab.
import { toNum, type LedgerTx, type MasterAccount } from "./ledger";

export type Warning = { level: "error" | "warn"; text: string; row?: number | undefined };

export function checkToday(accounts: MasterAccount[], txs: LedgerTx[]): Warning[] {
  const names = new Set(accounts.map((a) => a.name));
  const out: Warning[] = [];
  for (const t of txs) {
    if (t.from && !names.has(t.from)) out.push({ level: "error", row: t.row, text: `แถว ${t.row}: บัญชีต้นทาง "${t.from}" ไม่มีในรายชื่อบัญชี (คอลัมน์ U) ยอดจะไม่ถูกนับ` });
    if (t.to && !names.has(t.to)) out.push({ level: "error", row: t.row, text: `แถว ${t.row}: บัญชีปลายทาง "${t.to}" ไม่มีในรายชื่อบัญชี ยอดจะไม่ถูกนับ` });
    if (t.fromType === "ย้ายเงิน" && !t.to) out.push({ level: "warn", row: t.row, text: `แถว ${t.row}: ย้ายเงินแต่ไม่มีบัญชีปลายทาง` });
    if ((t.fromType === "ย้ายเงิน" || t.fromType === "กดเงิน") && toNum(t.out) === 0) out.push({ level: "warn", row: t.row, text: `แถว ${t.row}: ไม่มียอดเงินออก` });
    if (t.from && t.status !== "สำเร็จ") out.push({ level: "warn", row: t.row, text: `แถว ${t.row}: สถานะไม่ใช่ "สำเร็จ" ยอดจะไม่ถูกนับ` });
  }
  for (const a of accounts) if (a.net < 0) out.push({ level: "warn", text: `${a.name} ยอดสุทธิติดลบ ${a.net.toLocaleString("th-TH")} ฿` });
  return out;
}
