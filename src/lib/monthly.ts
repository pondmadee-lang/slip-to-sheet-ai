// Pure monthly aggregation over daily-tab rows (columns D..L).
import { toNum } from "./ledger";

export type MonthTx = { day: string; from: string; fromType: string; out: string; to: string; toType: string; in: string; fee: string; status: string };
export type AccountSum = { name: string; received: number; moved: number; withdrawn: number; fee: number; net: number; count: number };
export type DaySum = { day: string; received: number; moved: number; withdrawn: number; fee: number; count: number };

export const overallNet = (net: number, floating: number, creditCut: number) => Math.round((net + floating - creditCut) * 100) / 100;
type StandaloneDay = { day: string; total: number; count: number };
/** Only selected days contribute; these amounts never enter an account projection. */
export function standaloneSummary(days: { day: string; net: number }[], floating: StandaloneDay[], creditCut: StandaloneDay[]) {
  const rows = days.map(({ day, net }) => {
    const f = floating.filter((r) => r.day === day);
    const c = creditCut.filter((r) => r.day === day);
    const floatTotal = Math.round(f.reduce((n, r) => n + r.total, 0) * 100) / 100;
    const cutTotal = Math.round(c.reduce((n, r) => n + r.total, 0) * 100) / 100;
    return { day, net, floating: floatTotal, creditCut: cutTotal, floatingCount: f.reduce((n, r) => n + r.count, 0), creditCutCount: c.reduce((n, r) => n + r.count, 0), overall: overallNet(net, floatTotal, cutTotal) };
  });
  const net = rows.reduce((n, r) => n + r.net, 0);
  const floatingTotal = Math.round(rows.reduce((n, r) => n + r.floating, 0) * 100) / 100;
  const creditCutTotal = Math.round(rows.reduce((n, r) => n + r.creditCut, 0) * 100) / 100;
  return { rows, net, floating: floatingTotal, creditCut: creditCutTotal, overall: overallNet(net, floatingTotal, creditCutTotal), floatingCount: rows.reduce((n, r) => n + r.floatingCount, 0), creditCutCount: rows.reduce((n, r) => n + r.creditCutCount, 0) };
}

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
/** AD/AE use positive magnitudes; AC pending balances retain their sheet-calculated sign. */
export function addDepWd(sum: ReturnType<typeof summarizeMonth>, rows: DepWdRow[]) {
  const accounts = sum.accounts.map((a) => ({ ...a, deposit: 0, withdraw: 0, pending: 0 }));
  const days = sum.days.map((d) => ({ ...d, deposit: 0, withdraw: 0, pending: 0 }));
  const types = { ...sum.types, deposit: 0, withdraw: 0, pending: 0 };
  for (const r of rows) {
    const name = r.name.trim();
    const dep = Math.abs(toNum(r.deposit)), wd = Math.abs(toNum(r.withdraw)), pending = toNum(r.pending);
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
