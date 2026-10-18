import { toNum } from "./ledger";

export type ReceivedFinding = { tab: string; row: number; account: string; time: string; amount: number; reasons: string[]; kind: "transaction" | "account" };
export function auditReceivedDay(tab: string, transactions: string[][], accounts: string[][]): ReceivedFinding[] {
  const findings: ReceivedFinding[] = [];
  const names = new Set(accounts.map((r) => String(r[0] ?? "")).filter(Boolean));
  const included = new Map<string, number>();
  transactions.forEach((r, i) => {
    const account = String(r[7] ?? "");
    const incoming = toNum(r[9]);
    const transfer = r[4] === "ย้ายเงิน" && !!account && Math.abs(toNum(r[6])) > 0;
    if (incoming <= 0 && !transfer) return;
    const reasons: string[] = [];
    if (r[8] !== "รับเงิน") reasons.push(`I${i + 2}: ${r[8] || "ว่าง"} — ต้องเป็น รับเงิน`);
    if (!account) reasons.push(`H${i + 2}: ไม่มีบัญชีปลายทาง`);
    else if (!names.has(account)) reasons.push("บัญชีปลายทางไม่ตรงกับรายชื่อ U ของวันนั้น");
    if (r[11] !== "สำเร็จ") reasons.push(`L${i + 2}: ${r[11] || "ว่าง"} — ไม่ใช่ สำเร็จ`);
    if (incoming <= 0) reasons.push(`J${i + 2}: ไม่มียอดรับเงินบวก — ตรวจสูตรก่อน`);
    if (reasons.length) findings.push({ tab, row: i + 2, account, time: r[1] ?? "", amount: incoming > 0 ? incoming : Math.abs(toNum(r[6])), reasons, kind: "transaction" });
    else included.set(account, (included.get(account) ?? 0) + incoming);
  });
  accounts.forEach((r, i) => {
    const account = String(r[0] ?? "");
    if (!account) return;
    const expected = included.get(account) ?? 0;
    const actual = toNum(r[3]);
    if (String(r[3] ?? "").startsWith("#") || Math.abs(expected - actual) >= 0.005) {
      findings.push({ tab, row: i + 2, account, time: "", amount: Math.round((expected - actual) * 100) / 100, kind: "account", reasons: [`X${i + 2}: ยอดชีต ${r[3] || "ว่าง"} ไม่ตรงกับรายการที่เข้าเงื่อนไข ${expected.toLocaleString("th-TH", { minimumFractionDigits: 2 })} — ตรวจสูตรหรือช่วงแถว`] });
    }
  });
  return findings;
}