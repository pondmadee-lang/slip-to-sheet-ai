import * as s from "./sheets.server";
import { daySummary } from "./admin.server";
import { balanceComparison, dg, isDailyTab, tabNameFor } from "./ledger";

export const BALANCE_LOG = "ตรวจยอดปิดรายวัน";
export type BalanceEvidence = {
  day: string; chat: string; message: string; file: string; sentAt: string;
  account: string; bank: string; printed: string; balance: number | null;
  state: "received" | "read" | "unreadable"; note: string;
};
const headers = ["วันที่ปิดยอด", "Chat ID", "Message ID", "File ID", "เวลาส่ง", "บัญชี", "ธนาคาร", "เลขที่อ่านได้", "ยอดธนาคาร", "สถานะอ่าน", "หมายเหตุ"];
export async function readBalanceEvidence(fresh = false): Promise<BalanceEvidence[]> {
  if (!(await s.listTabs()).some((t) => t.title === BALANCE_LOG)) return [];
  const [rows = []] = await s.batchGet([s.rng(BALANCE_LOG, "A2:K")], fresh);
  const latest = new Map<string, BalanceEvidence>();
  for (const r of rows) {
    if (!r[1] || !r[2]) continue;
    latest.set(`${r[1]}:${r[2]}`, {
      day: r[0] ?? "", chat: r[1], message: r[2], file: r[3] ?? "", sentAt: r[4] ?? "",
      account: r[5] ?? "", bank: r[6] ?? "", printed: r[7] ?? "",
      balance: r[8] !== undefined && String(r[8]).trim() !== "" && Number.isFinite(Number(String(r[8]).replace(/,/g, ""))) ? Number(String(r[8]).replace(/,/g, "")) : null,
      state: r[9] === "read" ? "read" : r[9] === "received" ? "received" : "unreadable", note: r[10] ?? "",
    });
  }
  return [...latest.values()];
}

/** Append text-only evidence separately; never touch daily account balances. */
export async function logBalanceEvidence(e: BalanceEvidence) {
  return s.serialize(async () => {
    if (!(await s.listTabs()).some((t) => t.title === BALANCE_LOG)) {
      await s.sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests: [{ addSheet: { properties: { title: BALANCE_LOG, gridProperties: { rowCount: 10000, columnCount: 11, frozenRowCount: 1 } } } }] }) });
      await s.sheetsFetch(`/values/${s.rng(BALANCE_LOG, "A1:K1")}?valueInputOption=RAW`, { method: "PUT", body: JSON.stringify({ values: [headers] }) });
    }
    const [rows = []] = await s.batchGet([s.rng(BALANCE_LOG, "A2:K")], true);
    const values = [e.day, e.chat, e.message, e.file, e.sentAt, e.account, e.bank, e.printed, e.balance ?? "", e.state, e.note];
    return s.claimRow({ tab: BALANCE_LOG, start: rows.length + 2, cols: "A#:K#", used: (r) => r.some(Boolean),
      mine: (r) => r[1] === e.chat && r[2] === e.message && r[9] === e.state,
      write: async (row) => {
        if (row > 10000) throw new Error("ตารางตรวจยอดเต็ม กรุณาเก็บประวัติก่อน");
        await s.sheetsFetch(`/values/${s.rng(BALANCE_LOG, `A${row}:K${row}`)}?valueInputOption=RAW`, { method: "PUT", body: JSON.stringify({ values: [values] }) });
      },
    });
  });
}

export async function closingReport(requested: string) {
  const requestedDay = requested || tabNameFor();
  if (!isDailyTab(requestedDay)) throw new Error("วันที่ไม่ถูกต้อง");
  const tab = (await s.listTabs()).find((t) => isDailyTab(t.title) && dg(t.title) === dg(requestedDay))?.title ?? requestedDay;
  const [daily, evidence] = await Promise.all([daySummary(tab), readBalanceEvidence(true)]);
  const dayEvidence = evidence.filter((e) => dg(e.day) === dg(tab));
  const netIndex = daily.headers.findIndex((h) => h.column === "AF");
  const rows = daily.activeRows.map((row) => {
    const name = row.values[0] ?? "";
    const latest = dayEvidence.filter((e) => e.account === name).sort((a, b) => b.sentAt.localeCompare(a.sentAt) || Number(b.message) - Number(a.message))[0];
    const result = latest ? balanceComparison(row.values[netIndex] ?? "", latest.state === "read" ? latest.balance : null) : { status: "pending" as const, difference: null };
    return { ...row, evidence: latest ?? null, ...result };
  });
  return { tab, tabs: daily.tabs, headers: daily.headers, rows,
    unmatched: evidence.filter((e) => (!e.day || dg(e.day) === dg(tab)) && !rows.some((r) => r.values[0] === e.account)),
  };
}
