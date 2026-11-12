import * as s from "./sheets.server";
import { accountInput } from "./account-input";
import { accountRowValues, parseAccountMutationSnapshot } from "./account-mutation-snapshot";
import { normalizeBank, slipKeyFor, tabNameFor } from "./ledger";
import {
  CLOSED_ACCOUNTS_TAB,
  closedOnDay,
  isClosedAccount,
  readClosedAccounts,
} from "./closed-accounts";

const MASTER = "ต้นฉบับ",
  MAPPING = "Slip Account Mapping";
const manualColumns = [20, 22, 24, 29, 30, 32]; // U,W,Y,AD,AE,AG, never array-formula columns.
const numberOf = (name: string) => name.match(/(\d{6,20})\s*$/)?.[1] ?? "";
const changed = () => new Error("ข้อมูลบัญชีเปลี่ยนแล้ว กรุณาโหลดหน้าบัญชีใหม่ก่อนแก้ไข/ลบ");
type Rename = { person: string; bank: string; number: string };
type Request = {
  repeatCell: {
    range: {
      sheetId: number;
      startRowIndex: number;
      endRowIndex: number;
      startColumnIndex: number;
      endColumnIndex: number;
    };
    cell: { userEnteredValue?: { stringValue: string } };
    fields: string;
  };
};

/** Targeted, atomic writes; optimistic snapshots are NOT a distributed lock/CAS.
 * Never shift other accounts' cells, alter historical dates, or create a closure. */
async function mutateAccount(oldName: string, snapshot: string, rename?: Rename) {
  const expected = parseAccountMutationSnapshot(snapshot);
  const today = tabNameFor();
  if (expected.day !== today || expected.values[0]?.trim() !== oldName) throw changed();
  const data = rename ? accountInput.parse(rename) : undefined;
  const newBank = data ? normalizeBank(data.bank) : normalizeBank(expected.values[1]);
  const number = data?.number.replace(/\D/g, "") ?? numberOf(oldName);
  const newName = data ? [data.person.trim(), newBank, number].filter(Boolean).join(" ") : oldName;
  const oldBank = normalizeBank(expected.values[1]);
  return s.serialize(async () => {
    const tabs = await s.listTabs();
    const sheetId = (title: string) => {
      const id = tabs.find((t) => t.title === title)?.sheetId;
      if (id === undefined) throw changed();
      return id;
    };
    const targets = [MASTER, ...(tabs.some((t) => t.title === today) ? [today] : [])];
    for (const t of targets) sheetId(t);
    if (!targets.includes(expected.source))
      throw new Error("กรุณาสร้างแท็บวันนี้และโหลดหน้าบัญชีใหม่ก่อนแก้ไข/ลบ");
    sheetId(expected.source);
    sheetId(CLOSED_ACCOUNTS_TAB);
    sheetId(MAPPING);
    const ranges = [
      s.rng(expected.source, `U${expected.row}:AH${expected.row}`),
      ...targets.map((t) => s.rng(t, "U2:AH534")),
      s.rng(MAPPING, "A2:G500"),
    ];
    const mappingIndex = ranges.length - 1;
    const closedIndex = tabs.some((t) => t.title === CLOSED_ACCOUNTS_TAB)
      ? ranges.push(s.rng(CLOSED_ACCOUNTS_TAB, "A2:I1000")) - 1
      : -1;
    const refsIndex = targets.includes(today) ? ranges.push(s.rng(today, "A2:S534")) - 1 : -1;
    const before = await s.batchGet(ranges, true);
    if (JSON.stringify(accountRowValues(before[0]?.[0] ?? [])) !== JSON.stringify(expected.values))
      throw changed();
    const closed = closedOnDay(
      readClosedAccounts(closedIndex >= 0 ? (before[closedIndex] ?? []) : []),
      today,
    );
    if (isClosedAccount(oldName, oldBank, closed) || isClosedAccount(newName, newBank, closed))
      throw new Error("บัญชีนี้ปิดใช้งานแล้ว กรุณาโหลดหน้าใหม่หรือนำกลับผ่านทะเบียนบัญชีปิด");
    const requests: Request[] = [];
    const referenceNames = new Set([oldName, expected.values[0]!]);
    const affected: { grid: number; row: number; col: number; tab: string }[] = [];
    const cell = (tab: string, row: number, col: number, value?: string) =>
      requests.push({
        repeatCell: {
          range: {
            sheetId: sheetId(tab),
            startRowIndex: row - 1,
            endRowIndex: row,
            startColumnIndex: col,
            endColumnIndex: col + 1,
          },
          cell: value === undefined ? {} : { userEnteredValue: { stringValue: value } },
          fields: "userEnteredValue",
        },
      });
    for (const [i, tab] of targets.entries()) {
      const grid = before[i + 1] ?? [];
      const matches = grid.flatMap((r, n) => (String(r[0] ?? "").trim() === oldName ? [n] : []));
      if (matches.length !== 1)
        throw new Error(`ไม่พบบัญชีเดียวที่ตรงกันใน ${tab} กรุณาโหลดใหม่และตรวจชื่อบัญชี`);
      const index = matches[0]!;
      const row = grid[index]!;
      if (tab === today) referenceNames.add(String(row[0] ?? ""));
      if (normalizeBank(row[1]) !== oldBank || numberOf(String(row[0])) !== numberOf(oldName))
        throw changed();
      if (
        grid.some(
          (r, n) =>
            n !== index &&
            (String(r[0] ?? "").trim() === newName ||
              (number &&
                normalizeBank(r[1]) === newBank &&
                numberOf(String(r[0] ?? "")) === number)),
        )
      )
        throw new Error("ชื่อหรือเลขบัญชีปลายทางซ้ำ กรุณาตรวจสอบก่อนแก้ไข");
      if (rename && newName !== oldName) {
        cell(tab, index + 2, 20, newName);
        affected.push({ grid: i + 1, row: index, col: 0, tab });
      }
      if (!rename)
        for (const col of manualColumns) {
          cell(tab, index + 2, col);
          affected.push({ grid: i + 1, row: index, col: col - 20, tab });
        }
    }
    const mapping = before[mappingIndex] ?? [];
    const mapRows = mapping.flatMap((r, i) => (String(r[1] ?? "").trim() === oldName ? [i] : []));
    if (
      mapRows.length > 1 ||
      mapping.some(
        (r, i) =>
          !mapRows.includes(i) &&
          (String(r[1] ?? "").trim() === newName ||
            (number &&
              normalizeBank(r[2]) === newBank &&
              (String(r[3] ?? "") || numberOf(String(r[1] ?? ""))) === number)),
      )
    )
      throw new Error("รายการจับคู่บัญชีซ้ำ กรุณาตรวจสอบก่อนแก้ไข");
    for (const index of mapRows) {
      if (rename && newName !== oldName)
        [number ? slipKeyFor(newBank, number) : "", newName, newBank, number].forEach((v, col) => {
          cell(MAPPING, index + 2, col, v);
          affected.push({ grid: mappingIndex, row: index, col, tab: MAPPING });
        });
      if (!rename)
        for (let col = 0; col < 7; col++) {
          cell(MAPPING, index + 2, col);
          affected.push({ grid: mappingIndex, row: index, col, tab: MAPPING });
        }
    }
    if (rename && newName !== oldName && refsIndex >= 0) {
      // Exact same-day identity references only; do not relabel history or formulas.
      for (const [index, row] of (before[refsIndex] ?? []).entries())
        for (const col of [3, 7, 15])
          if (referenceNames.has(String(row[col] ?? ""))) {
            cell(today, index + 2, col, newName);
            affected.push({ grid: refsIndex, row: index, col, tab: today });
          }
    }
    const formulas = affected.length ? await s.batchGet(ranges, true, "FORMULA") : [];
    if (affected.some((a) => String(formulas[a.grid]?.[a.row]?.[a.col] ?? "").startsWith("=")))
      throw new Error("พบสูตรในเซลล์ที่จะเปลี่ยน ระบบหยุดเพื่อรักษาสูตร กรุณาตรวจชีต");
    const latest = await s.batchGet(ranges, true);
    if (JSON.stringify(latest) !== JSON.stringify(before)) throw changed();
    if (!requests.length) return { name: newName, ok: true };
    await s.sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests }) });
    const columnName = (col: number) => {
      let value = col + 1,
        result = "";
      while (value) {
        result = String.fromCharCode(65 + ((value - 1) % 26)) + result;
        value = Math.floor((value - 1) / 26);
      }
      return result;
    };
    for (let start = 0; start < requests.length; start += 40) {
      const group = requests.slice(start, start + 40);
      const verifyRanges = group.map((request, i) => {
        const r = request.repeatCell.range;
        const address = `${columnName(r.startColumnIndex)}${r.startRowIndex + 1}`;
        return s.rng(affected[start + i]!.tab, `${address}:${address}`);
      });
      const after = await s.batchGet(verifyRanges, true);
      if (
        group.some(
          (request, i) =>
            String(after[i]?.[0]?.[0] ?? "") !==
            (request.repeatCell.cell.userEnteredValue?.stringValue ?? ""),
        )
      )
        throw new Error("บันทึกแล้วแต่ตรวจสอบไม่ตรง กรุณาโหลดหน้าใหม่และตรวจชีต อย่าทำซ้ำทันที");
    }
    return { name: newName, ok: true };
  });
}

export const renameAccountSafely = (oldName: string, data: Rename & { snapshot: string }) =>
  mutateAccount(oldName, data.snapshot, data);
export const deleteAccountSafely = (name: string, snapshot: string) =>
  mutateAccount(name, snapshot);
