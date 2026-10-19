import { combinedSummary } from "./summary-extras";
import { monthlySignedAmount } from "./monthly-display";
import { toNum } from "./ledger";

type DayInput = { day: string; deposit: number; withdraw: number; fee: number; pending: number; withdrawn: number };
type ExtraInput = { day: string; total: number };
export type ReportAmounts = { deposit: number; withdraw: number; profit: number; charges: number; cash: number; net: number; floating: number; creditCut: number; fee: number; pending: number };
export type ReportDay = ReportAmounts & { day: string };
export type NetTx = { from?: string; fromType?: string; out?: string; fee?: string; status?: string };
const round = (n: number) => Math.round(n * 100) / 100;

/** Same success/non-empty-source rules as summarizeMonth, for one day's transactions. */
export function dayFeeCash(txs: NetTx[]) {
  let fee = 0, cash = 0;
  for (const t of txs) {
    if ((t.status ?? "").trim() !== "สำเร็จ" || !t.from?.trim()) continue;
    fee += Math.abs(toNum(t.fee));
    if (t.fromType === "กดเงิน") cash += Math.abs(toNum(t.out));
  }
  return { fee: round(fee), cash: round(cash) };
}

/** Presentation-only report: no account balances or transaction-net changes. */
export function monthlyReport(days: DayInput[], floating: ExtraInput[] = [], creditCut: ExtraInput[] = []) {
  const floats = new Map(floating.map((r) => [r.day, r.total]));
  const cuts = new Map(creditCut.map((r) => [r.day, r.total]));
  const rows: ReportDay[] = days.map((d) => {
    const f = floats.get(d.day) ?? 0, c = cuts.get(d.day) ?? 0;
    const money = combinedSummary(d.deposit, d.withdraw, f, c);
    const fee = monthlySignedAmount("fee", d.fee);
    const r: ReportDay = { day: d.day, ...money, floating: f, creditCut: c, fee, pending: d.pending, charges: round(fee + d.pending), cash: monthlySignedAmount("withdrawn", d.withdrawn), net: 0 };
    r.net = round(r.profit + r.charges + r.cash);
    return r;
  });
  return { rows, total: totalReport(rows) };
}

export function totalReport(rows: ReportAmounts[]): ReportAmounts {
  const total: ReportAmounts = { deposit: 0, withdraw: 0, profit: 0, charges: 0, cash: 0, net: 0, floating: 0, creditCut: 0, fee: 0, pending: 0 };
  for (const row of rows) for (const key of Object.keys(total) as (keyof ReportAmounts)[]) total[key] = round(total[key] + row[key]);
  return total;
}