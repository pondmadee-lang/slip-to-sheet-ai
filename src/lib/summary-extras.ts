import { toNum, dg } from "./ledger";
import { floatingTotal, FLOATING_DEPOSIT, CREDIT_CUT } from "./pending";

export const SUMMARY_EXTRAS_TAB = "ยอดเสริมสรุป";
export type ExtraKind = "floating" | "creditCut" | "lateDeposit";
export function summaryExtras(day: string, stored: string[][], legacy: string[][]) {
  const rows = legacy.map((r) => ({ type: String(r[0] ?? ""), amount: r[2] }));
  const pick = (kind: ExtraKind, label: string) => {
    const found = stored.find((r) => dg(r[0] ?? "") === dg(day) && r[1] === kind);
    if (found) return { total: Math.abs(toNum(found[2])), count: toNum(found[3]) };
    const old = floatingTotal(rows, label);
    return { ...old, total: Math.abs(old.total) };
  };
  const late = stored.find((r) => dg(r[0] ?? "") === dg(day) && r[1] === "lateDeposit");
  return { floating: pick("floating", FLOATING_DEPOSIT), creditCut: pick("creditCut", CREDIT_CUT), lateDeposit: { total: late ? Math.abs(toNum(late[2])) : 0, count: late ? toNum(late[3]) : 0 } };
}
export function combinedSummary(baseDeposit: number, baseWithdraw: number, floating: number, creditCut: number) {
  const outgoing = Math.round((Math.abs(baseWithdraw) + Math.abs(creditCut)) * 100) / 100;
  const deposit = Math.round((baseDeposit + floating) * 100) / 100;
  return { deposit, withdraw: outgoing === 0 ? 0 : -outgoing, profit: Math.round((deposit - outgoing) * 100) / 100 };
}