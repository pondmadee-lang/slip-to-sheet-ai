import * as s from "./sheets.server";
import { restoreClosedInput } from "./account-input";
import { CLOSED_ACCOUNTS_TAB, closedAccountKey, closedOnDay, isClosedAccount, readClosedAccounts } from "./closed-accounts";
import { accountAppendRow } from "./account-sync";
import { slipKeyFor, tabNameFor, toNum } from "./ledger";

const a1 = (tab: string, range: string) => `'${tab.replace(/'/g, "''")}'!${range}`;
const write = (data: { range: string; values: (string | number)[][] }[]) => s.sheetsFetch("/values:batchUpdate", { method: "POST", body: JSON.stringify({ valueInputOption: "RAW", data }) });

/** Require a verified full number before moving a frozen balance back into one active row. */
export async function restoreClosedAccount(input: unknown) {
  const data = restoreClosedInput.parse(input);
  return s.serialize(async () => {
    const today = tabNameFor();
    const tabs = await s.listTabs();
    if (!tabs.some((t) => t.title === CLOSED_ACCOUNTS_TAB)) throw new Error("ไม่พบทะเบียนบัญชีปิดใช้งาน");
    const [raw = []] = await s.batchGet([s.rng(CLOSED_ACCOUNTS_TAB, "A2:I1000")], true);
    const registry = readClosedAccounts(raw);
    const matches = registry.filter((a) => closedAccountKey(a) === data.key && (!data.closedOn || a.closedOn === data.closedOn));
    if (matches.length > 1) throw new Error("มีประวัติปิดหลายรอบ กรุณารีเฟรชแล้วเลือกรายการล่าสุด");
    const account = matches[0];
    if (!account) throw new Error("ไม่พบบัญชีปิดใช้งานนี้ กรุณารีเฟรช");
    const number = data.number;
    if (account.number && account.number !== number) throw new Error("เลขบัญชีไม่ตรงกับเลขเดิมของบัญชีนี้");
    const person = account.displayName.replace(new RegExp(`\\s+${account.bank}\\s*$`, "i"), "").trim();
    const name = `${person} ${account.bank} ${number}`;
    if (account.reopenedOn) {
      if (account.restoredName !== name) throw new Error("บัญชีนี้นำกลับมาใช้งานด้วยเลขบัญชีอื่นแล้ว");
      return { name, day: account.reopenedOn, alreadyRestored: true };
    }
    if (!closedOnDay([account], today).length) throw new Error("ยังไม่ถึงวันที่ปิดใช้งานบัญชีนี้");
    if (isClosedAccount(name, account.bank, closedOnDay(registry.filter((a) => a !== account), today))) throw new Error("เลขบัญชีนี้ตรงกับบัญชีปิดอื่น");
    const registryRows = raw.flatMap((r, i) => {
      const entry = r.some(Boolean) ? readClosedAccounts([r])[0] : undefined;
      return entry && closedAccountKey(entry) === data.key && entry.closedOn === account.closedOn ? [i + 2] : [];
    });
    if (registryRows.length !== 1) throw new Error("ทะเบียนบัญชีซ้ำ กรุณาตรวจสอบก่อนนำกลับ");

    // Check collisions before creating today's tab or reserving any rows.
    const targets = ["ต้นฉบับ", today];
    const grids = await s.batchGet(targets.filter((t) => tabs.some((x) => x.title === t)).map((t) => s.rng(t, "U2:AF534")), true);
    const check = (grid: string[][]) => {
      const own = grid.filter((r) => isClosedAccount(r[0] ?? "", r[1] || account.bank, [account]));
      if (own.length > 1) throw new Error("พบบัญชีเดิมหลายแถว กรุณาตรวจสอบก่อนนำกลับ");
      if (grid.some((r) => (r[0] ?? "").match(/(\d{6,20})\s*$/)?.[1] === number && (r[1] || account.bank) === account.bank && !own.includes(r))) throw new Error("เลขบัญชีนี้มีอยู่ในบัญชีหลักแล้ว");
    };
    grids.forEach(check);
    const [map = []] = await s.batchGet([s.rng("Slip Account Mapping", "A2:G500")], true);
    const mapRows = map.flatMap((r, i) => isClosedAccount(r[1] ?? "", r[2] || account.bank, [account]) ? [i + 2] : []);
    if (mapRows.length > 1 || map.some((r) => r[2] === account.bank && r[3] === number && !isClosedAccount(r[1] ?? "", account.bank, [account]))) throw new Error("เลขบัญชีหรือรายการจับคู่ซ้ำ กรุณาตรวจสอบ");
    await s.ensureTab(today);
    const planned: { tab: string; row: number }[] = [];
    for (const tab of targets) {
      const [grid = []] = await s.batchGet([s.rng(tab, "U2:AF534")], true);
      check(grid);
      const idx = grid.findIndex((r) => isClosedAccount(r[0] ?? "", r[1] || account.bank, [account]));
      // Reserve under the still-closed identity. A retry can safely reuse this row.
      const row = idx >= 0 ? idx + 2 : await s.claimRow({ tab, start: accountAppendRow(grid), cols: "U#:U#", used: (r) => !!String(r[0] ?? "").trim(), mine: (r) => r[0] === account.name,
        write: async (row) => { if (row > 534) throw new Error("รายการบัญชีเต็มแล้ว"); await write([{ range: a1(tab, `U${row}`), values: [[account.name]] }]); },
      });
      planned.push({ tab, row });
    }
    const mappingRow = mapRows[0] ?? await s.claimRow({ tab: "Slip Account Mapping", start: accountAppendRow(map), cols: "A#:G#", used: (r) => r.some(Boolean), mine: (r) => r[1] === account.name,
      write: async (row) => { if (row > 500) throw new Error("รายการจับคู่บัญชีเต็มแล้ว"); await write([{ range: a1("Slip Account Mapping", `A${row}:G${row}`), values: [["", account.name, account.bank, "", "", "", ""]] }]); },
    });
    // Confirm the full-name alias before changing U. It remains closed during formula
    // recalculation, including when old movements still reference a numberless name.
    account.aliases = [...new Set([...account.aliases, name])].filter((n) => n !== account.name);
    await write([
      { range: a1(CLOSED_ACCOUNTS_TAB, `G${registryRows[0]}`), values: [[JSON.stringify(account.aliases)]] },
      ...planned.map((p) => ({ range: a1(p.tab, `U${p.row}`), values: [[name]] })),
    ]);
    const current = planned.find((p) => p.tab === today)!;
    const finalGrids = await s.batchGet(planned.map((p) => s.rng(p.tab, "U2:AF534")), true);
    finalGrids.forEach((grid, i) => {
      check(grid);
      const p = planned[i]!;
      if (!isClosedAccount(grid[p.row - 2]?.[0] ?? "", account.bank, [account])) throw new Error("แถวบัญชีเปลี่ยนระหว่างนำกลับ กรุณารีเฟรช");
    });
    const [state = []] = await s.batchGet([s.rng(today, `U${current.row}:AF${current.row}`)], true);
    const r = state[0] ?? [];
    if (r[0] !== name) throw new Error("แถวบัญชีเปลี่ยนระหว่างนำกลับ กรุณารีเฟรช");
    if (String(r[11] ?? "").startsWith("#")) throw new Error("สูตรสุทธิมีข้อผิดพลาด กรุณาตรวจสอบก่อนนำกลับ");
    const opening = Math.round((toNum(r[2]) + account.net - toNum(r[11])) * 100) / 100;
    const sheet = tabs.find((t) => t.title === CLOSED_ACCOUNTS_TAB)!;
    const meta = await s.sheetsFetch<{ sheets: { properties: { sheetId: number; gridProperties: { columnCount: number } } }[] }>("?fields=sheets.properties(sheetId,gridProperties.columnCount)");
    const cols = meta.sheets.find((t) => t.properties.sheetId === sheet.sheetId)!.properties.gridProperties.columnCount;
    if (cols < 9) await s.sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests: [{ appendDimension: { sheetId: sheet.sheetId, dimension: "COLUMNS", length: 9 - cols } }] }) });
    const [latest = [], latestMap = []] = await s.batchGet([s.rng(CLOSED_ACCOUNTS_TAB, `A${registryRows[0]}:I${registryRows[0]}`), s.rng("Slip Account Mapping", `A${mappingRow}:G${mappingRow}`)], true);
    const unchanged = readClosedAccounts(latest)[0];
    if (!unchanged || JSON.stringify(unchanged) !== JSON.stringify(account) || !isClosedAccount(latestMap[0]?.[1] ?? "", account.bank, [account])) throw new Error("ข้อมูลบัญชีเปลี่ยนระหว่างนำกลับ กรุณารีเฟรชก่อนทำซ้ำ");
    // One atomic values request activates the account and removes its frozen contribution together.
    await write([
      ...planned.map((p) => ({ range: a1(p.tab, `U${p.row}`), values: [[name]] })),
      { range: a1(today, `W${current.row}`), values: [[opening]] },
      { range: a1("Slip Account Mapping", `A${mappingRow}:D${mappingRow}`), values: [[slipKeyFor(account.bank, number), name, account.bank, number]] },
      { range: a1("Slip Account Mapping", `G${mappingRow}`), values: [[planned.find((p) => p.tab === "ต้นฉบับ")!.row]] },
      { range: a1(CLOSED_ACCOUNTS_TAB, "H1:I1"), values: [["นำกลับวันที่", "ชื่อบัญชีที่นำกลับ"]] },
      { range: a1(CLOSED_ACCOUNTS_TAB, `H${registryRows[0]}:I${registryRows[0]}`), values: [[today, name]] },
    ]);
    const [saved = [], balance = []] = await s.batchGet([s.rng(CLOSED_ACCOUNTS_TAB, `H${registryRows[0]}:I${registryRows[0]}`), s.rng(today, `U${current.row}:AF${current.row}`)], true);
    if (saved[0]?.[0] !== today || saved[0]?.[1] !== name || balance[0]?.[0] !== name || Math.abs(toNum(balance[0]?.[11]) - account.net) > .005) throw new Error("บันทึกนำกลับแล้ว แต่ตรวจสอบยอดไม่ผ่าน กรุณารีเฟรชตรวจบัญชีก่อนทำซ้ำ");
    return { name, day: today, alreadyRestored: false };
  });
}
