import { toNum, dg } from "./ledger";
import { floatingTotal, FLOATING_DEPOSIT, CREDIT_CUT } from "./pending";

export const SUMMARY_EXTRAS_TAB = "ยอดเสริมสรุป";
export type ExtraKind = "floating" | "creditCut";
export function summaryExtras(day: string, stored: string[][], legacy: string[][]) {
  const rows = legacy.map((r) => ({ type: String(r[0] ?? ""), amount: r[2] }));
  const pick = (kind: ExtraKind, label: string) => {
    const found = stored.find((r) => dg(r[0] ?? "") === dg(day) && r[1] === kind);
    return found ? { total: Math.abs(toNum(found[2])), count: toNum(found[3]) } : floatingTotal(rows, label);
  };
  return { floating: pick("floating", FLOATING_DEPOSIT), creditCut: pick("creditCut", CREDIT_CUT) };
}
export function combinedSummary(baseDeposit: number, baseWithdraw: number, floating: number, creditCut: number) {
  return { deposit: Math.round((baseDeposit + floating) * 100) / 100, withdraw: -Math.round((Math.abs(baseWithdraw) + Math.abs(creditCut)) * 100) / 100 };
}