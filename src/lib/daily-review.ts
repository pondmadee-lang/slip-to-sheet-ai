export const SHEET_COLUMNS = ["U", "V", "W", "X", "Z", "AA", "AB", "AC", "AD", "AE", "AF"] as const;
const offsets = [0, 1, 2, 3, 5, 6, 7, 8, 9, 10, 11];
export function sheetDaily(grid: string[][]) {
  return {
    headers: offsets.map((i, j) => ({ column: SHEET_COLUMNS[j], label: String(grid[0]?.[i] ?? "") })),
    rows: grid.slice(1).flatMap((r, i) => String(r[0] ?? "").trim() ? [{ row: i + 2, values: offsets.map((c) => String(r[c] ?? "")) }] : []),
  };
}
export type SlipHistory = { tab: string; time: string; msgId: string; result: string; ref: string; amount: string; row: string; note: string; raw?: string | undefined; chatId?: string | undefined; fileId?: string | undefined };
export const slipKey = (e: SlipHistory) => `${e.chatId ?? ""}|${e.msgId}`;
export function latestSlips(rows: string[][], day: string): SlipHistory[] {
  const latest = new Map<string, SlipHistory>();
  for (const r of rows) {
    if (r[0] !== day) continue;
    const e: SlipHistory = { tab: r[0] ?? "", time: r[1] ?? "", msgId: r[2] ?? "", result: r[3] ?? "", ref: r[4] ?? "", amount: r[5] ?? "", row: r[6] ?? "", note: r[7] ?? "", raw: r[8] ?? "", chatId: r[9] ?? "", fileId: r[10] ?? "" };
    const key = slipKey(e);
    const previous = latest.get(key);
    // An incoming Telegram retry must not replace an already completed attempt.
    if (e.result === "รับรูป" && previous && ["บันทึก", "รอตรวจ", "ซ้ำ", "ไม่ใช่สลิป"].includes(previous.result)) continue;
    latest.set(key, { ...e, fileId: e.fileId || previous?.fileId || "", raw: e.raw || previous?.raw || "" });
  }
  return [...latest.values()];
}
export const visibleSlips = (rows: SlipHistory[]) => rows.filter((e) => e.result !== "ซ้ำ" && e.result !== "ไม่ใช่สลิป");