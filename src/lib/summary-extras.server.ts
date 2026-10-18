import * as s from "./sheets.server";
import { dg, isDailyTab, toNum } from "./ledger";
import { SUMMARY_EXTRAS_TAB, type ExtraKind } from "./summary-extras";

export async function readSummaryExtras() {
  if (!(await s.listTabs()).some((t) => t.title === SUMMARY_EXTRAS_TAB)) return [];
  return (await s.batchGet([s.rng(SUMMARY_EXTRAS_TAB, "A2:E10000")]))[0] ?? [];
}
export async function writeSummaryExtra(i: { tab: string; total: number; count: number; kind?: ExtraKind | undefined }) {
  if (!isDailyTab(i.tab) || !Number.isFinite(i.total) || i.total < 0 || !Number.isInteger(i.count) || i.count < 0) throw new Error("ยอดสรุปไม่ถูกต้อง");
  return s.serialize(async () => {
    const tabs = await s.listTabs();
    if (!tabs.some((t) => t.title === i.tab)) throw new Error(`ไม่พบแท็บ ${i.tab}`);
    if (!tabs.some((t) => t.title === SUMMARY_EXTRAS_TAB)) {
      await s.sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests: [{ addSheet: { properties: { title: SUMMARY_EXTRAS_TAB } } }] }) });
    }
    const [rows = []] = await s.batchGet([s.rng(SUMMARY_EXTRAS_TAB, "A2:E10000")], true);
    const kind = i.kind ?? "floating";
    const idx = rows.findIndex((r) => dg(r[0] ?? "") === dg(i.tab) && r[1] === kind);
    const values = [i.tab, kind, i.total, i.count, new Date().toISOString()];
    const write = (row: number) => s.sheetsFetch("/values:batchUpdate", { method: "POST", body: JSON.stringify({ valueInputOption: "RAW", data: [{ range: `'${SUMMARY_EXTRAS_TAB}'!A${row}:E${row}`, values: [values] }] }) });
    const mine = (r: string[]) => r[0] === i.tab && r[1] === kind && Math.abs(toNum(r[2]) - i.total) < 0.005 && toNum(r[3]) === i.count;
    if (idx >= 0) {
      await write(idx + 2);
      const [check = []] = await s.batchGet([s.rng(SUMMARY_EXTRAS_TAB, `A${idx + 2}:E${idx + 2}`)], true);
      if (!mine(check[0] ?? [])) throw new Error("ยอดสรุปเปลี่ยนระหว่างบันทึก กรุณาลองใหม่");
      return { tab: i.tab, row: idx + 2, replaced: true };
    }
    const row = await s.claimRow({ tab: SUMMARY_EXTRAS_TAB, start: rows.length + 2, cols: "A#:E#", used: (r) => r.some(Boolean), write, mine });
    return { tab: i.tab, row, replaced: false };
  });
}