import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ listTabs: vi.fn(), batchGet: vi.fn(), sheetsFetch: vi.fn(), claimRow: vi.fn() }));
vi.mock("./sheets.server", () => ({ ...mocks, rng: (tab: string, range: string) => `${tab}!${range}`, serialize: (fn: () => Promise<unknown>) => fn() }));
import { deactivateAccount } from "./deactivate-account.server";
import { CLOSED_ACCOUNTS_TAB, closedDailySummary, readClosedAccounts } from "./closed-accounts";
import { sheetDaily } from "./daily-review";
const day = "01/11/69", name = "Fixture SCB 0123456789", MASTER = "ต้นฉบับ";
const input = () => ({ name, bank: "SCB", day, expectedNet: -12.34 });
const account = () => [name, "SCB", "100", "7", "5", "1", "2", "3", "4", "8", "9", "-12.34", "ok"];
const other = () => ["Other BBL 9999999999", "BBL", "50", "", "", "", "", "", "", "", "", "50", ""];
let registry: string[][], books: Record<string, string[][]>, formulas: Record<string, string[][]>, failClear: boolean;
const tabs = [
  { title: day, sheetId: 2 },
  { title: CLOSED_ACCOUNTS_TAB, sheetId: 4 },
  { title: MASTER, sheetId: 1 },
  { title: "Slip Account Mapping", sheetId: 3 },
  { title: "31/10/69", sheetId: 5 },
];
const shown = (rows: string[][]) => sheetDaily([["ชื่อ"], ...rows]).rows.map((r) => ({ values: [r.values[0]!, r.values[1]!, r.values[10]!] }));
beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-01T05:00:00Z"));
  failClear = false; registry = []; formulas = {};
  books = { [day]: [account(), other()], [MASTER]: [other(), account()], "Slip Account Mapping": [["6789", name, "SCB", "0123456789", "", "", "3"]], "31/10/69": [account()], "N:S": [["user", "12:00", name, "อื่นๆ", "ค้าง", "20"]] };
  mocks.listTabs.mockResolvedValue(tabs);
  mocks.batchGet.mockImplementation(async (ranges: string[], _fresh?: boolean, render?: string) => ranges.map((r) => {
    const tab = r.split("!")[0]!;
    if (tab === CLOSED_ACCOUNTS_TAB) return structuredClone(registry);
    if (render === "FORMULA" && formulas[tab]) return structuredClone(formulas[tab]);
    return structuredClone(books[tab] ?? []);
  }));
  mocks.claimRow.mockImplementation(async (p: { start: number; write: (row: number) => Promise<unknown>; mine: (r: string[]) => boolean }) => {
    await p.write(p.start); expect(p.mine(registry[p.start - 2]!)).toBe(true); return p.start;
  });
  mocks.sheetsFetch.mockImplementation(async (path: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    if (path === "/values:batchUpdate") {
      expect(body.valueInputOption).toBe("RAW"); expect(body.data).toHaveLength(1);
      const write = body.data[0]; expect(write.range).toMatch(new RegExp(`^'${CLOSED_ACCOUNTS_TAB}'!A\\d+:I\\d+$`));
      registry[Number(write.range.match(/!A(\d+)/)[1]) - 2] = write.values[0].map(String);
      return {};
    }
    expect(path).toBe(":batchUpdate");
    if (failClear) throw new Error("sheet unavailable");
    for (const request of body.requests) {
      const cell = request.repeatCell;
      expect(cell.fields).toBe("userEnteredValue"); expect(cell.cell).toEqual({});
      expect(cell.range.endRowIndex - cell.range.startRowIndex).toBe(1);
      expect(cell.range.endColumnIndex - cell.range.startColumnIndex).toBe(1);
      const tab = tabs.find((t) => t.sheetId === cell.range.sheetId)!.title;
      expect([day, MASTER]).toContain(tab);
      const row = books[tab]![cell.range.startRowIndex - 1]!;
      row[cell.range.startColumnIndex - 20] = "";
    }
    return {};
  });
});
afterEach(() => vi.useRealTimers());
it("archives the frozen net, then clears only manual cells on today and the template", async () => {
  const mapping = structuredClone(books["Slip Account Mapping"]);
  const history = structuredClone(books["31/10/69"]);
  const pending = structuredClone(books["N:S"]);
  const kept = [1, 3, 5, 6, 7, 8, 11];
  expect(await deactivateAccount(input())).toMatchObject({ net: -12.34, day, alreadyClosed: false });
  for (const tab of [day, MASTER]) {
    const row = books[tab]!.find((r) => r.includes("SCB"))!;
    for (const c of [0, 2, 4, 9, 10, 12]) expect(row[c]).toBe("");
    for (const c of kept) expect(row[c]).toBe(account()[c]);
    expect(books[tab]).toHaveLength(2);
  }
  expect(books[day]![1]).toEqual(other());
  expect(books[MASTER]![0]).toEqual(other());
  expect(books["Slip Account Mapping"]).toEqual(mapping);
  expect(books["31/10/69"]).toEqual(history);
  expect(books["N:S"]).toEqual(pending);
  expect(registry[0]?.slice(0, 5)).toEqual([name, "SCB", "0123456789", "-12.34", day]);
  const summary = closedDailySummary([{ column: "U" }, { column: "V" }, { column: "AF" }], shown(books[day]!), readClosedAccounts(registry), day);
  expect(summary).toMatchObject({ activeNet: 50, closedNet: -12.34, totalNet: 37.66 });
  expect(summary.activeRows.map((r) => r.values[0])).toEqual([other()[0]]);
  const writes = mocks.sheetsFetch.mock.calls.map((c) => c[0]);
  expect(writes).toEqual(["/values:batchUpdate", ":batchUpdate"]);
  expect(await deactivateAccount(input())).toMatchObject({ alreadyClosed: true, net: -12.34 });
  expect(mocks.sheetsFetch).toHaveBeenCalledTimes(2);
  expect(registry).toHaveLength(1);
});
it.each(["#REF!", "", "NaN", "Infinity"])("refuses invalid AF %s with no writes", async (amount) => {
  books[day]![0]![11] = amount; await expect(deactivateAccount(input())).rejects.toThrow("ยอดสุทธิ"); expect(mocks.sheetsFetch).not.toHaveBeenCalled();
});
it("rejects stale balance, stale day, missing today, duplicate identities, and a missing template before any write", async () => {
  await expect(deactivateAccount({ ...input(), expectedNet: 0 })).rejects.toThrow("ยอดสุทธิเปลี่ยน");
  await expect(deactivateAccount({ ...input(), day: "31/10/69" })).rejects.toThrow("วันที่เปลี่ยน");
  books[day]!.push(account()); await expect(deactivateAccount(input())).rejects.toThrow("หลายแถว");
  books[day]!.pop();
  books[MASTER]!.push(account()); await expect(deactivateAccount(input())).rejects.toThrow("ต้นฉบับ");
  mocks.listTabs.mockResolvedValue([{ title: CLOSED_ACCOUNTS_TAB, sheetId: 4 }, { title: MASTER, sheetId: 1 }]);
  await expect(deactivateAccount(input())).rejects.toThrow("แท็บวันนี้");
  mocks.listTabs.mockResolvedValue(tabs.filter((t) => t.title !== MASTER));
  await expect(deactivateAccount(input())).rejects.toThrow("ต้นฉบับ");
  expect(mocks.sheetsFetch).not.toHaveBeenCalled();
  expect(books[day]![0]![0]).toBe(name);
});
it("rejects malformed requests before sheet reads", async () => {
  await expect(deactivateAccount({ ...input(), expectedNet: Infinity })).rejects.toThrow();
  await expect(deactivateAccount({ ...input(), bank: "unknown" })).rejects.toThrow();
  expect(mocks.listTabs).not.toHaveBeenCalled();
});
it("appends a new closure after reopening without overwriting prior balances or dates", async () => {
  registry = [["Fixture SCB", "SCB", "", "5", "30/10/69", "Fixture SCB", JSON.stringify([name]), "31/10/69", name]];
  const old = structuredClone(registry[0]);
  await deactivateAccount(input());
  expect(registry).toHaveLength(2); expect(registry[0]).toEqual(old);
  expect(books[day]![0]![0]).toBe("");
  const all = readClosedAccounts(registry);
  const headers = [{ column: "AF" }];
  expect(closedDailySummary(headers, [], all, "30/10/69").closedNet).toBe(5);
  expect(closedDailySummary(headers, [], all, "31/10/69").closedNet).toBe(0);
  expect(closedDailySummary(headers, [], all, day).closedNet).toBe(-12.34);
});
it("blocks repeated close/reopen cycles within one day rather than rewriting history", async () => {
  registry = [[name, "SCB", "0123456789", "5", day, "Fixture SCB", "[]", day, name]];
  await expect(deactivateAccount(input())).rejects.toThrow("วันถัดไป"); expect(mocks.sheetsFetch).not.toHaveBeenCalled();
});
it("detects a concurrent balance change immediately before writing", async () => {
  mocks.claimRow.mockImplementation(async (p: { write: (row: number) => Promise<unknown> }) => { books[day]![0]![11] = "99"; await p.write(2); });
  await expect(deactivateAccount(input())).rejects.toThrow("ข้อมูลเปลี่ยน"); expect(mocks.sheetsFetch).not.toHaveBeenCalled();
  expect(books[day]![0]![0]).toBe(name);
});
it("keeps the archive when clearing the daily row fails, and a retry clears without a second archive", async () => {
  failClear = true;
  await expect(deactivateAccount(input())).rejects.toThrow("บันทึกปิดใช้งานแล้ว");
  expect(registry).toHaveLength(1);
  expect(books[day]![0]![0]).toBe(name);
  expect(books[MASTER]![1]![0]).toBe(name);
  failClear = false;
  expect(await deactivateAccount(input())).toMatchObject({ alreadyClosed: true, net: -12.34 });
  expect(registry).toHaveLength(1);
  expect(books[day]![0]![0]).toBe("");
  expect(books[MASTER]![1]![0]).toBe("");
  expect(mocks.sheetsFetch.mock.calls.filter((c) => c[0] === "/values:batchUpdate")).toHaveLength(1);
});
it("stops before archiving when a cell to clear contains a formula", async () => {
  formulas[MASTER] = books[MASTER]!.map((r) => [...r]);
  formulas[MASTER]![1]![2] = "=100";
  await expect(deactivateAccount(input())).rejects.toThrow("สูตร");
  expect(mocks.sheetsFetch).not.toHaveBeenCalled();
  expect(registry).toEqual([]);
  expect(books[day]![0]![0]).toBe(name);
});
