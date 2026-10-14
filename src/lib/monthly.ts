// Pure monthly aggregation over daily-tab rows (columns D..L).
import { toNum } from "./ledger";

export type MonthTx = { day: string; from: string; fromType: string; out: string; to: string; toType: string; in: string; fee: string; status: string };
export type AccountSum = { name: string; received: number; moved: number; withdrawn: number; fee: number; net: number; count: number };
export type DaySum = { day: string; received: number; moved: number; withdrawn: number; fee: number; count: number };

export function summarizeMonth(txs: MonthTx[]) {
  const acc = new Map<string, AccountSum>();
  const days = new Map<string, DaySum>();
  const types = { moved: 0, withdrawn: 0, received: 0, fee: 0 };
  const get = (name: string) => {
    let a = acc.get(name);
    if (!a) { a = { name, received: 0, moved: 0, withdrawn: 0, fee: 0, net: 0, count: 0 }; acc.set(name, a); }
    return a;
  };
  for (const t of txs) {
    if (t.status.trim() !== "สำเร็จ") continue;
    let d = days.get(t.day);
    if (!d) { d = { day: t.day, received: 0, moved: 0, withdrawn: 0, fee: 0, count: 0 }; days.set(t.day, d); }
    d.count++;
    const out = Math.abs(toNum(t.out));
    const fee = Math.abs(toNum(t.fee));
    const inn = Math.abs(toNum(t.in));
    if (t.from.trim()) {
      const a = get(t.from.trim());
      a.count++;
      if (t.fromType === "ย้ายเงิน") { a.moved += out; d.moved += out; types.moved += out; }
      if (t.fromType === "กดเงิน") { a.withdrawn += out; d.withdrawn += out; types.withdrawn += out; }
      a.fee += fee; d.fee += fee; types.fee += fee;
    }
    if (t.to.trim() && t.toType === "รับเงิน") {
      const a = get(t.to.trim());
      a.count++;
      a.received += inn; d.received += inn; types.received += inn;
    }
  }
  const accounts = [...acc.values()].map((a) => ({ ...a, net: a.received - a.moved - a.withdrawn - a.fee })).sort((x, y) => y.count - x.count);
  return { accounts, days: [...days.values()].sort((a, b) => a.day.localeCompare(b.day)), types };
}
