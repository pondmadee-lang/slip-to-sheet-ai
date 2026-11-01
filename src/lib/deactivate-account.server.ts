import * as s from "./sheets.server";
import { deactivateAccountInput } from "./account-input";
import { CLOSED_ACCOUNTS_TAB, closedOnDay, isClosedAccount, readClosedAccounts } from "./closed-accounts";
import { normalizeBank, tabNameFor } from "./ledger";
import { accountAppendRow } from "./account-sync";

/** Freeze a verified current AF balance in the existing registry; never delete daily rows. */
export async function deactivateAccount(input: unknown) {
  const data = deactivateAccountInput.parse(input);
  return s.serialize(async () => {
    const today = tabNameFor();
    if (data.day !== today) throw new Error("วันที่เปลี่ยนแล้ว กรุณารีเฟรชก่อนปิดใช้งาน");
    const tabs = await s.listTabs();
    if (!tabs.some((t) => t.title === today)) throw new Error("ยังไม่มีแท็บวันนี้ กรุณาสร้างวันใหม่ก่อนปิดใช้งาน");
    if (!tabs.some((t) => t.title === CLOSED_ACCOUNTS_TAB)) throw new Error("ไม่พบทะเบียนบัญชีปิดใช้งาน กรุณาตั้งค่าทะเบียนก่อน");
    const ranges = [s.rng(CLOSED_ACCOUNTS_TAB, "A2:I1000"), s.rng(today, "U2:AF534")];
    const [raw = [], grid = []] = await s.batchGet(ranges, true);
    const registry = readClosedAccounts(raw);
    const existing = closedOnDay(registry, today).find((a) => isClosedAccount(data.name, data.bank, [a]));
    if (existing) return { name: existing.name, net: existing.net, day: existing.closedOn, alreadyClosed: true };
    const number = data.name.match(/(\d{6,20})\s*$/)?.[1] ?? "";
    const entry = { name: data.name, bank: data.bank, number, net: 0, closedOn: today,
      displayName: data.name.replace(/\s+\d{6,20}\s*$/, ""), aliases: [] as string[] };
    const history = registry.filter((a) => isClosedAccount(data.name, data.bank, [a]));
    // Day-granularity metadata cannot represent two distinct closures on the same day.
    if (history.some((a) => a.closedOn === today)) throw new Error("บัญชีนี้ปิดและนำกลับวันนี้แล้ว กรุณาปิดอีกครั้งวันถัดไปเพื่อรักษาประวัติ");
    entry.aliases = [...new Set(history.flatMap((a) => [a.name, ...a.aliases, a.restoredName ?? ""]))].filter((n) => n && n !== entry.name);
    const own = grid.filter((r) => isClosedAccount(r[0] ?? "", r[1] ?? "", [entry]));
    if (own.length !== 1 || own[0]?.[0]?.trim() !== data.name || normalizeBank(own[0]?.[1] ?? "") !== data.bank) throw new Error("บัญชีเปลี่ยนหรือพบหลายแถว กรุณารีเฟรชตรวจสอบ");
    const amount = String(own[0][11] ?? "").replace(/,/g, "").trim();
    if (!/^-?\d+(\.\d+)?$/.test(amount) || !Number.isFinite(Number(amount))) throw new Error("ยอดสุทธิยังไม่พร้อมหรือสูตรผิดพลาด กรุณาตรวจสอบก่อนปิดใช้งาน");
    entry.net = Math.round(Number(amount) * 100) / 100;
    if (Math.abs(entry.net - data.expectedNet) > .005) throw new Error("ยอดสุทธิเปลี่ยนแล้ว กรุณารีเฟรชและยืนยันยอดใหม่");
    const rowValues = [entry.name, entry.bank, entry.number, String(entry.net), entry.closedOn, entry.displayName, JSON.stringify(entry.aliases), "", ""];
    // Validate the entire new timeline before any write; no new columns or migrations.
    readClosedAccounts([...raw, rowValues]);
    await s.claimRow({ tab: CLOSED_ACCOUNTS_TAB, start: accountAppendRow(raw), cols: "A#:I#", used: (r) => r.some(Boolean),
      mine: (r) => JSON.stringify(r.slice(0, 7)) === JSON.stringify(rowValues.slice(0, 7)) && !r[7] && !r[8],
      write: async (row) => {
        if (row > 1000) throw new Error("ทะเบียนบัญชีปิดเต็มแล้ว");
        const latest = await s.batchGet(ranges, true);
        if (JSON.stringify(latest) !== JSON.stringify([raw, grid])) throw new Error("ข้อมูลเปลี่ยนระหว่างปิดใช้งาน กรุณารีเฟรชก่อนทำซ้ำ");
        await s.sheetsFetch("/values:batchUpdate", { method: "POST", body: JSON.stringify({ valueInputOption: "RAW", data: [
          { range: `'${CLOSED_ACCOUNTS_TAB}'!A${row}:I${row}`, values: [[entry.name, entry.bank, entry.number, entry.net, entry.closedOn, entry.displayName, JSON.stringify(entry.aliases), "", ""]] },
        ] }) });
      },
    });
    const [saved = []] = await s.batchGet([ranges[0]!], true);
    const closed = closedOnDay(readClosedAccounts(saved), today).filter((a) => isClosedAccount(data.name, data.bank, [a]));
    if (closed.length !== 1 || closed[0]?.net !== entry.net) throw new Error("บันทึกแล้วแต่ตรวจสอบไม่ผ่าน กรุณารีเฟรชตรวจทะเบียนก่อนทำซ้ำ");
    return { name: entry.name, net: entry.net, day: today, alreadyClosed: false };
  });
}
