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

export type DepWdRow = { day: string; name: string; deposit: string; withdraw: string; pending?: string };
/** Merge per-day AD (deposit) / AE (withdraw) cells into a month summary; amounts become positive. */
export function addDepWd(sum: ReturnType<typeof summarizeMonth>, rows: DepWdRow[]) {
  const accounts = sum.accounts.map((a) => ({ ...a, deposit: 0, withdraw: 0, pending: 0 }));
  const days = sum.days.map((d) => ({ ...d, deposit: 0, withdraw: 0, pending: 0 }));
  const types = { ...sum.types, deposit: 0, withdraw: 0, pending: 0 };
  for (const r of rows) {
    const name = r.name.trim();
    const dep = Math.abs(toNum(r.deposit)), wd = Math.abs(toNum(r.withdraw)), pending = Math.abs(toNum(r.pending));
    if (!name) continue;
    let a = accounts.find((x) => x.name === name);
    if (!a) { a = { name, received: 0, moved: 0, withdrawn: 0, fee: 0, net: 0, count: 0, deposit: 0, withdraw: 0, pending: 0 }; accounts.push(a); }
    let d = days.find((x) => x.day === r.day);
    if (!d) { d = { day: r.day, received: 0, moved: 0, withdrawn: 0, fee: 0, count: 0, deposit: 0, withdraw: 0, pending: 0 }; days.push(d); }
    a.deposit += dep; a.withdraw += wd; d.deposit += dep; d.withdraw += wd; types.deposit += dep; types.withdraw += wd;
    a.pending += pending; d.pending += pending; types.pending += pending;
  }
  days.sort((a, b) => a.day.localeCompare(b.day));
  return { accounts, days, types };
}

/** Reuse the same rules for the month and each account/day; no additional sheet reads. */
export function fullMonth(txs: MonthTx[], rows: DepWdRow[], dates: string[]) {
  const sum = addDepWd(summarizeMonth(txs), rows);
  const daily = dates.map((day) => ({ day, sum: addDepWd(summarizeMonth(txs.filter((t) => t.day === day)), rows.filter((r) => r.day === day)) }));
  const accountDays = daily.flatMap(({ day, sum: d }) => d.accounts.map((a) => ({ ...a, day })));
  const days = daily.map(({ day, sum: d }) => ({ day, ...d.types, net: d.accounts.reduce((n, a) => n + a.net, 0), count: d.days.reduce((n, x) => n + x.count, 0) }));
  return { ...sum, days, accountDays, types: { ...sum.types, net: sum.accounts.reduce((n, a) => n + a.net, 0) } };
}
