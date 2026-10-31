import * as s from "./sheets.server";
import { CLOSED_ACCOUNTS_TAB, closedAccountKey, readClosedAccounts, type ClosedAccount } from "./closed-accounts";

export async function readClosedRegistry(fresh = false) {
  if (!(await s.listTabs()).some((t) => t.title === CLOSED_ACCOUNTS_TAB)) return [];
  return readClosedAccounts((await s.batchGet([s.rng(CLOSED_ACCOUNTS_TAB, "A2:I1000")], fresh))[0] ?? []);
}

/** Idempotent metadata import; daily account cells and all formulas remain untouched. */
export async function importClosedAccounts(input: ClosedAccount[]) {
  const rows = input.map((a) => [a.name, a.bank, a.number, a.net, a.closedOn, a.displayName, JSON.stringify(a.aliases)]);
  const entries = readClosedAccounts(rows.map((r) => r.map(String)));
  if (!entries.length) throw new Error("ไม่มีบัญชีปิดใช้งาน");
  return s.serialize(async () => {
    const tabs = await s.listTabs();
    if (!tabs.some((t) => t.title === CLOSED_ACCOUNTS_TAB)) {
      const sheetId = (crypto.getRandomValues(new Uint32Array(1))[0]! % 2_000_000_000) + 1;
      const values = [["ชื่อบัญชีอ้างอิง", "ธนาคาร", "เลขบัญชี", "สุทธิเมื่อปิด (บาท)", "เริ่มรวมวันที่", "ชื่อแสดง", "ชื่อเดิม (JSON)", "นำกลับวันที่", "ชื่อบัญชีที่นำกลับ"], ...rows];
      await s.sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests: [
        { addSheet: { properties: { sheetId, title: CLOSED_ACCOUNTS_TAB, gridProperties: { rowCount: 1000, columnCount: 9, frozenRowCount: 1 } } } },
        { updateCells: { range: { sheetId, startRowIndex: 0, endRowIndex: values.length, startColumnIndex: 0, endColumnIndex: 9 }, rows: values.map((row) => ({ values: row.map((v) => ({ userEnteredValue: typeof v === "number" ? { numberValue: v } : { stringValue: v } })) })), fields: "userEnteredValue" } },
      ] }) });
    } else {
      const stored = await readClosedRegistry(true);
      // Repeating the same import is safe; conflicting balances require explicit review.
      for (const a of entries) {
        const old = stored.find((b) => closedAccountKey(b) === closedAccountKey(a));
        if (old) { if (JSON.stringify(old) !== JSON.stringify(a)) throw new Error("บัญชีนี้มีข้อมูลปิดใช้งานต่างจากเดิม กรุณาตรวจสอบ"); continue; }
        await s.claimRow({ tab: CLOSED_ACCOUNTS_TAB, start: 2, cols: "A#:G#", used: (r) => r.some(Boolean), mine: (r) => r[0] === a.name && Number(r[3]) === a.net && r[4] === a.closedOn,
          write: async (row) => { if (row > 1000) throw new Error("ทะเบียนบัญชีปิดเต็มแล้ว"); await s.sheetsFetch("/values:batchUpdate", { method: "POST", body: JSON.stringify({ valueInputOption: "RAW", data: [{ range: `'${CLOSED_ACCOUNTS_TAB}'!A${row}:G${row}`, values: [[a.name, a.bank, a.number, a.net, a.closedOn, a.displayName, JSON.stringify(a.aliases)]] }] }) }); },
        });
      }
    }
    const saved = await readClosedRegistry(true);
    for (const a of entries) if (!saved.some((b) => closedAccountKey(b) === closedAccountKey(a) && JSON.stringify(a) === JSON.stringify(b))) throw new Error("ตรวจสอบบัญชีปิดหลังบันทึกไม่สำเร็จ");
    return { count: entries.length, net: entries.reduce((n, a) => n + Math.round(a.net * 100), 0) / 100 };
  });
}
