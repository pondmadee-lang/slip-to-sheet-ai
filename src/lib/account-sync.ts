import { dg, isDailyTab, tabNameFor } from "./ledger";

/** Existing daily tabs only, from month start through Bangkok today (inclusive). */
export function accountDailyTabs(tabs: string[], today = tabNameFor()) {
  const current = dg(today);
  return tabs.filter((tab) => {
    const day = dg(tab);
    return isDailyTab(tab) && day.slice(2) === current.slice(2)
      && Number(day.slice(0, 2)) >= 1 && Number(day.slice(0, 2)) <= Number(current.slice(0, 2));
  }).sort((a, b) => dg(a).localeCompare(dg(b)));
}

/** Append after all existing account rows; never reuse a row with old amounts. */
export function accountAppendRow(rows: string[][]) {
  let n = rows.length;
  while (n > 0 && !(rows[n - 1] ?? []).some((v) => String(v).trim())) n--;
  return n + 2;
}