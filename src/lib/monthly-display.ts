import { fmtBaht } from "./ledger";

export type MonthlyAmountKey = "deposit" | "withdraw" | "creditCut" | "pending" | "fee" | "withdrawn" | "moved" | "received" | "net";

/** Presentation only: underlying aggregation and transaction-net rules stay unchanged. */
export function monthlySignedAmount(key: MonthlyAmountKey, value: number) {
  return ["withdraw", "creditCut", "fee", "withdrawn", "moved"].includes(key)
    ? (value === 0 ? 0 : -Math.abs(value)) : value;
}

export function formatMonthlyAmount(value: number) {
  return `${value > 0 ? "+" : ""}${fmtBaht(value)}`;
}