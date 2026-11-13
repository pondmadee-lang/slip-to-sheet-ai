import * as s from "./sheets.server";
import { deactivateAccountInput } from "./account-input";
import { CLOSED_ACCOUNTS_TAB, closedOnDay, isClosedAccount, readClosedAccounts, type ClosedAccount } from "./closed-accounts";
import { normalizeBank, tabNameFor } from "./ledger";
import { accountAppendRow } from "./account-sync";

const MASTER = "ต้นฉบับ";
/** Hand-typed account cells. Row 2 owns the array formulas, so these clears must not touch them. */
const manualColumns = [20, 22, 24, 29, 30, 32]; // U, W, Y, AD, AE, AG
const removalFailed = "บันทึกปิดใช้งานแล้ว แต่เอาชื่อออกจากตารางวันนี้และต้นฉบับไม่สำเร็จ กรุณากดปิดใช้งานอีกครั้ง";

type Tab = { title: string; sheetId: number };
const matches = (grid: string[][], entry: ClosedAccount) => grid.flatMap((r, i) => {
  const name = String(r[0] ?? "").trim();
  return name && isClosedAccount(name, r[1] ?? "", [entry]) ? [i] : [];
});

function formulaBlocked(archived: boolean) {
  const reason = "พบสูตรในเซลล์ที่จะเปลี่ยน ระบบหยุดเพื่อรักษาสูตร กรุณาตรวจชีต";
  return new Error(archived ? `บันทึกปิดใช้งานแล้ว แต่${reason}` : reason);
}

/** Clear U/W/Y/AD/AE/AG in place. Empty userEnteredValue removes a typed value without writing "" or shifting rows. */
function clearRequests(sheetId: number, row: number) {
  return manualColumns.map((col) => ({ repeatCell: {
    range: { sheetId, startRowIndex: row - 1, endRowIndex: row, startColumnIndex: col, endColumnIndex: col + 1 },
    cell: {}, fields: "userEnteredValue",
  } }));
}

async function assertTypedCells(titles: string[], entry: ClosedAccount, archived: boolean) {
  const ranges = titles.map((title) => s.rng(title, "U2:AG534"));
  const [values, formulas] = await Promise.all([s.batchGet(ranges, true), s.batchGet(ranges, true, "FORMULA")]);
  titles.forEach((_, i) => {
    for (const index of matches(values[i] ?? [], entry))
      for (const col of manualColumns)
        if (String(formulas[i]?.[index]?.[col - 20] ?? "").trim().startsWith("=")) throw formulaBlocked(archived);
  });
}

/** Drop the closed identity from today's tab and the template after the registry row is durable. */
async function removeFromDailyTables(all: Tab[], entry: ClosedAccount, today: string) {
  const targets = [today, MASTER].map((title) => {
    const tab = all.find((t) => t.title === title);
    if (!tab || typeof tab.sheetId !== "number") throw new Error(removalFailed);
    return tab;
  });
  const ranges = targets.map((t) => s.rng(t.title, "U2:AG534"));
  const grids = await s.batchGet(ranges, true);
  const planned: { tab: Tab; index: number }[] = [];
  targets.forEach((tab, i) => {
    const hits = matches(grids[i] ?? [], entry);
    if (hits.length > 1) throw new Error(`บันทึกปิดใช้งานแล้ว แต่พบบัญชีหลายแถวใน ${tab.title} จึงยังไม่เอาออกจากตาราง กรุณาตรวจสอบ`);
    if (hits[0] !== undefined) planned.push({ tab, index: hits[0] });
  });
  if (!planned.length) return;
  const formulas = await s.batchGet(ranges, true, "FORMULA");
  for (const p of planned) {
    const grid = formulas[targets.findIndex((t) => t.sheetId === p.tab.sheetId)] ?? [];
    for (const col of manualColumns)
      if (String(grid[p.index]?.[col - 20] ?? "").trim().startsWith("=")) throw formulaBlocked(true);
  }
  try {
    await s.sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests: planned.flatMap((p) => clearRequests(p.tab.sheetId, p.index + 2)) }) });
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("บันทึกปิดใช้งานแล้ว")) throw error;
    throw new Error(removalFailed);
  }
  const after = await s.batchGet(ranges, true);
  const stuck = planned.some((p) => {
    const row = after[targets.findIndex((t) => t.sheetId === p.tab.sheetId)]?.[p.index] ?? [];
    return manualColumns.some((col) => String(row[col - 20] ?? "").trim());
  });
  if (stuck) throw new Error("บันทึกปิดใช้งานแล้ว แต่ตรวจชื่อในตารางไม่ผ่าน กรุณากดปิดใช้งานอีกครั้ง");
}

/** Freeze today's AF in the registry, then clear that account from today and ต้นฉบับ. */
export async function deactivateAccount(input: unknown) {
  const data = deactivateAccountInput.parse(input);
  return s.serialize(async () => {
    const today = tabNameFor();
    if (data.day !== today) throw new Error("วันที่เปลี่ยนแล้ว กรุณารีเฟรชก่อนปิดใช้งาน");
    const tabs = await s.listTabs();
    if (!tabs.some((t) => t.title === today)) throw new Error("ยังไม่มีแท็บวันนี้ กรุณาสร้างวันใหม่ก่อนปิดใช้งาน");
    if (!tabs.some((t) => t.title === CLOSED_ACCOUNTS_TAB)) throw new Error("ไม่พบทะเบียนบัญชีปิดใช้งาน กรุณาตั้งค่าทะเบียนก่อน");
    if (!tabs.some((t) => t.title === MASTER)) throw new Error("ไม่พบแท็บต้นฉบับ กรุณาตรวจสอบก่อนปิดใช้งาน");
    for (const title of [today, MASTER]) {
      const tab = tabs.find((t) => t.title === title);
      if (!tab || typeof tab.sheetId !== "number") throw new Error("ไม่พบรหัสแท็บที่จะเอาบัญชีออก กรุณาตรวจสอบก่อนปิดใช้งาน");
    }
    const ranges = [s.rng(CLOSED_ACCOUNTS_TAB, "A2:I1000"), s.rng(today, "U2:AG534"), s.rng(MASTER, "U2:AG534")];
    const [raw = [], grid = [], template = []] = await s.batchGet(ranges, true);
    const registry = readClosedAccounts(raw);
    const existing = closedOnDay(registry, today).find((a) => isClosedAccount(data.name, data.bank, [a]));
    if (existing && existing.closedOn !== today) return { name: existing.name, net: existing.net, day: existing.closedOn, alreadyClosed: true };
    if (existing) {
      await removeFromDailyTables(tabs, existing, today);
      return { name: existing.name, net: existing.net, day: existing.closedOn, alreadyClosed: true };
    }
    const number = data.name.match(/(\d{6,20})\s*$/)?.[1] ?? "";
    const entry: ClosedAccount = { name: data.name, bank: data.bank, number, net: 0, closedOn: today,
      displayName: data.name.replace(/\s+\d{6,20}\s*$/, ""), aliases: [] };
    const history = registry.filter((a) => isClosedAccount(data.name, data.bank, [a]));
    // Day-granularity metadata cannot represent two distinct closures on the same day.
    if (history.some((a) => a.closedOn === today)) throw new Error("บัญชีนี้ปิดและนำกลับวันนี้แล้ว กรุณาปิดอีกครั้งวันถัดไปเพื่อรักษาประวัติ");
    entry.aliases = [...new Set(history.flatMap((a) => [a.name, ...a.aliases, a.restoredName ?? ""]))].filter((n) => n && n !== entry.name);
    const ownIndexes = matches(grid, entry);
    const own = grid[ownIndexes[0] ?? -1];
    if (ownIndexes.length !== 1 || !own || own[0]?.trim() !== data.name || normalizeBank(own[1] ?? "") !== data.bank) throw new Error("บัญชีเปลี่ยนหรือพบหลายแถว กรุณารีเฟรชตรวจสอบ");
    const templateIndexes = matches(template, entry);
    if (templateIndexes.length > 1) throw new Error("พบบัญชีหลายแถวในต้นฉบับ กรุณาตรวจสอบก่อนปิดใช้งาน");
    const amount = String(own[11] ?? "").replace(/,/g, "").trim();
    if (!/^-?\d+(\.\d+)?$/.test(amount) || !Number.isFinite(Number(amount))) throw new Error("ยอดสุทธิยังไม่พร้อมหรือสูตรผิดพลาด กรุณาตรวจสอบก่อนปิดใช้งาน");
    entry.net = Math.round(Number(amount) * 100) / 100;
    if (Math.abs(entry.net - data.expectedNet) > .005) throw new Error("ยอดสุทธิเปลี่ยนแล้ว กรุณารีเฟรชและยืนยันยอดใหม่");
    await assertTypedCells([today, MASTER], entry, false);
    const rowValues = [entry.name, entry.bank, entry.number, String(entry.net), entry.closedOn, entry.displayName, JSON.stringify(entry.aliases), "", ""];
    // Validate the entire new timeline before any write; no new columns or migrations.
    readClosedAccounts([...raw, rowValues]);
    await s.claimRow({ tab: CLOSED_ACCOUNTS_TAB, start: accountAppendRow(raw), cols: "A#:I#", used: (r) => r.some(Boolean),
      mine: (r) => JSON.stringify(r.slice(0, 7)) === JSON.stringify(rowValues.slice(0, 7)) && !r[7] && !r[8],
      write: async (row) => {
        if (row > 1000) throw new Error("ทะเบียนบัญชีปิดเต็มแล้ว");
        const latest = await s.batchGet(ranges, true);
        if (JSON.stringify(latest) !== JSON.stringify([raw, grid, template])) throw new Error("ข้อมูลเปลี่ยนระหว่างปิดใช้งาน กรุณารีเฟรชก่อนทำซ้ำ");
        await s.sheetsFetch("/values:batchUpdate", { method: "POST", body: JSON.stringify({ valueInputOption: "RAW", data: [
          { range: `'${CLOSED_ACCOUNTS_TAB}'!A${row}:I${row}`, values: [[entry.name, entry.bank, entry.number, entry.net, entry.closedOn, entry.displayName, JSON.stringify(entry.aliases), "", ""]] },
        ] }) });
      },
    });
    const [saved = []] = await s.batchGet([ranges[0]!], true);
    const closed = closedOnDay(readClosedAccounts(saved), today).filter((a) => isClosedAccount(data.name, data.bank, [a]));
    if (closed.length !== 1 || closed[0]?.net !== entry.net) throw new Error("บันทึกแล้วแต่ตรวจสอบไม่ผ่าน กรุณารีเฟรชตรวจทะเบียนก่อนทำซ้ำ");
    await removeFromDailyTables(tabs, entry, today);
    return { name: entry.name, net: entry.net, day: today, alreadyClosed: false };
  });
}
