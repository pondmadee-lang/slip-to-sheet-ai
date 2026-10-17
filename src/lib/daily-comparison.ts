import { dg, isDailyTab, toNum } from "./ledger";
import { netWithExtras } from "./pending";

export type DailyComparisonSource = {
  headers: { column: string | undefined }[];
  rows: { values: string[] }[];
  floating: { total: number };
  creditCut: { total: number };
};
export function tabISO(tab: string) {
  if (!isDailyTab(tab)) return "";
  const d = dg(tab);
  return `${2500 + Number(d.slice(4, 6)) - 543}-${d.slice(2, 4)}-${d.slice(0, 2)}`;
}
export function rangeTabs(tabs: string[], from: string, to: string) {
  if (!from || !to || from > to) return [];
  return tabs.filter((t) => { const d = tabISO(t); return d && d >= from && d <= to; })
    .sort((a, b) => tabISO(a).localeCompare(tabISO(b)));
}
export function dailyRangeTotals(days: DailyComparisonSource[]) {
  let floating = 0, creditCut = 0, net = 0;
  for (const day of days) {
    floating += day.floating.total;
    creditCut -= Math.abs(day.creditCut.total);
    const ci = day.headers.findIndex((h) => h.column === "AF");
    if (ci >= 0) net += day.rows.reduce((sum, row) => sum + toNum(row.values[ci] ?? ""), 0);
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  return { floating: round(floating), creditCut: round(creditCut), grand: netWithExtras(net, floating, creditCut), days: days.length };
}