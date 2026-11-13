import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ listTabs: vi.fn(), batchGet: vi.fn(), sheetsFetch: vi.fn(), claimRow: vi.fn(), ensureTab: vi.fn() }));
vi.mock("./sheets.server", () => ({ ...mocks, rng: (tab: string, range: string) => `${tab}!${range}`, serialize: (f: () => Promise<unknown>) => f() }));
import { restoreClosedAccount } from "./restore-closed.server";
import { CLOSED_ACCOUNTS_TAB, closedAccountKey, closedDailySummary, readClosedAccounts } from "./closed-accounts";

const today = "01/11/69";
let store: Map<string, string[][]>, deltas: Map<string, number>, failFinal: boolean;
const col = (text: string) => [...text].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
function parse(range: string) {
  const m = range.match(/^'?(.+?)'?!([A-Z]+)(\d+):?([A-Z]+)?(\d+)?$/)!;
  return { tab: m[1]!, start: Number(m[3]), end: Number(m[5] || m[3]), c: col(m[2]!) - (["ต้นฉบับ", today].includes(m[1]!) ? 20 : 0), endC: col(m[4] || m[2]!) - (["ต้นฉบับ", today].includes(m[1]!) ? 20 : 0) };
}
function read(range: string) {
  const p = parse(range), grid = store.get(p.tab) ?? [];
  return grid.slice(p.start - 2, Math.min(p.end - 1, grid.length)).map((r, i) => {
    const row = [...r];
    if (["ต้นฉบับ", today].includes(p.tab) && row[0]) { row[1] = "SCB"; row[11] = String((Number(row[2]) || 0) + (deltas.get(`${p.tab}:${p.start + i}:${row[0]}`) || 0)); }
    return row.slice(p.c, p.endC + 1);
  });
}
function put(range: string, values: (string | number)[][]) {
  const p = parse(range), grid = store.get(p.tab)!;
  // Header writes do not occupy the row-2-based fixture grid.
  if (p.start === 1) return;
  values.forEach((row, i) => { const idx = p.start - 2 + i; while (grid.length <= idx) grid.push([]); row.forEach((v, j) => { grid[idx]![p.c + j] = String(v); }); });
}
const key = () => closedAccountKey(readClosedAccounts(store.get(CLOSED_ACCOUNTS_TAB)!)[0]!);
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-01T04:00:00Z"));
  vi.clearAllMocks(); deltas = new Map(); failFinal = false;
  store = new Map([[CLOSED_ACCOUNTS_TAB, [["Alice SCB", "SCB", "", "12.34", "31/10/69", "Alice SCB", "[]"]]], ["ต้นฉบับ", [["Bob SCB 9999999999", "SCB", "0"]]], [today, [["Bob SCB 9999999999", "SCB", "20"]]], ["Slip Account Mapping", [["9999", "Bob SCB 9999999999", "SCB", "9999999999"]]]]);
  mocks.listTabs.mockImplementation(async () => [...store.keys()].map((title, sheetId) => ({ title, sheetId })));
  mocks.batchGet.mockImplementation(async (ranges: string[]) => ranges.map(read));
  mocks.ensureTab.mockResolvedValue(false);
  mocks.sheetsFetch.mockImplementation(async (path: string, init?: { body: string }) => {
    if (path.startsWith("?")) return { sheets: [{ properties: { sheetId: 0, gridProperties: { columnCount: 7 } } }] };
    if (path === ":batchUpdate") return {};
    const body = JSON.parse(init!.body);
    if (failFinal && body.data.some((d: { range: string }) => d.range.endsWith("H1:I1"))) { failFinal = false; throw new Error("temporary failure"); }
    body.data.forEach((d: { range: string; values: (string | number)[][] }) => put(d.range, d.values));
    return {};
  });
  mocks.claimRow.mockImplementation(async (p: { tab: string; start: number; cols: string; used: (r: string[]) => boolean; write: (row: number) => Promise<unknown>; mine: (r: string[]) => boolean }) => {
    let row = p.start; while (p.used(read(`${p.tab}!${p.cols.replace(/#/g, String(row))}`)[0] ?? [])) row++;
    await p.write(row); expect(p.mine(read(`${p.tab}!${p.cols.replace(/#/g, String(row))}`)[0] ?? [])).toBe(true); return row;
  });
});
afterEach(() => vi.useRealTimers());
it.each(["", "123", "1234abc567", "123456789012345678901"])("rejects missing or invalid account number %s before any sheet access", async (number) => {
  await expect(restoreClosedAccount({ key: key(), number })).rejects.toThrow(); expect(mocks.listTabs).not.toHaveBeenCalled(); expect(mocks.sheetsFetch).not.toHaveBeenCalled();
});
it("requires the recorded original number and rejects another active account's number", async () => {
  await expect(restoreClosedAccount({ key: key(), number: "9999999999" })).rejects.toThrow("บัญชีหลัก");
  expect(mocks.sheetsFetch).not.toHaveBeenCalled();
  store.get(CLOSED_ACCOUNTS_TAB)![0]![2] = "0123456789";
  await expect(restoreClosedAccount({ key: key(), number: "1111111111" })).rejects.toThrow("เลขเดิม");
});
it("restores a missing account once, preserves zeros, and keeps the combined net unchanged", async () => {
  const k = key();
  expect(await restoreClosedAccount({ key: k, number: "012-345-6789" })).toMatchObject({ name: "Alice SCB 0123456789", alreadyRestored: false });
  const rows = read(`${today}!U2:AF534`).map((r) => ({ values: [r[0]!, r[1]!, r[11]!] }));
  const summary = closedDailySummary([{ column: "U" }, { column: "V" }, { column: "AF" }], rows, readClosedAccounts(store.get(CLOSED_ACCOUNTS_TAB)!), today);
  expect(summary).toMatchObject({ closedNet: 0, activeNet: 32.34, totalNet: 32.34 });
  const writes = mocks.sheetsFetch.mock.calls.length;
  expect(await restoreClosedAccount({ key: k, number: "0123456789" })).toMatchObject({ alreadyRestored: true });
  expect(mocks.sheetsFetch).toHaveBeenCalledTimes(writes);
  expect(store.get(today)!.filter((r) => r[0] === "Alice SCB 0123456789")).toHaveLength(1);
  expect(store.get("Slip Account Mapping")![1]![3]).toBe("0123456789");
});
it("reuses an existing account row and adjusts W without overwriting movements or formulas", async () => {
  for (const tab of ["ต้นฉบับ", today]) store.get(tab)!.push(["Alice SCB", "SCB", "100", "", "", "", "", "", "", "", "8"]);
  deltas.set(`${today}:3:Alice SCB`, -10);
  await restoreClosedAccount({ key: key(), number: "0123456789" });
  expect(store.get(today)).toHaveLength(2);
  expect(store.get(today)![1]![2]).toBe("12.34");
  expect(store.get(today)![1]![10]).toBe("8");
  expect(mocks.sheetsFetch.mock.calls.flatMap(([, init]) => init && JSON.parse(init.body).data || []).filter((d: { range: string }) => d.range.startsWith(`'${today}'`)).map((d: { range: string }) => d.range)).toEqual([`'${today}'!U3`, `'${today}'!U3`, `'${today}'!W3`]);
});
it("adjusts the opening balance against movements still eligible under an unchanged full name", async () => {
  store.get(CLOSED_ACCOUNTS_TAB)![0]![0] = "Alice SCB 0123456789";
  store.get(CLOSED_ACCOUNTS_TAB)![0]![2] = "0123456789";
  for (const tab of ["ต้นฉบับ", today]) store.get(tab)!.push(["Alice SCB 0123456789", "SCB", "100"]);
  deltas.set(`${today}:3:Alice SCB 0123456789`, -10);
  await restoreClosedAccount({ key: key(), number: "0123456789" });
  expect(store.get(today)![1]![2]).toBe("22.34");
});
it("keeps the frozen contribution after a failed activation and safely reuses reservations on retry", async () => {
  const k = key(); failFinal = true;
  await expect(restoreClosedAccount({ key: k, number: "0123456789" })).rejects.toThrow("temporary failure");
  expect(readClosedAccounts(store.get(CLOSED_ACCOUNTS_TAB)!)[0]?.reopenedOn).toBeUndefined();
  await restoreClosedAccount({ key: k, number: "0123456789" });
  expect(store.get(today)).toHaveLength(2);
  expect(store.get(today)![1]![2]).toBe("12.34");
});

it("puts a cleared account back on today and the template and reuses its mapping row", async () => {
  for (const tab of ["ต้นฉบับ", today]) store.get(tab)!.push(["", "SCB", "", "", "", "", "", "", "", "", "", "12.34"]);
  store.get("Slip Account Mapping")!.push(["", "Alice SCB", "SCB", "", "", "", "9"]);
  await restoreClosedAccount({ key: key(), number: "0123456789" });
  for (const tab of ["ต้นฉบับ", today]) {
    expect(store.get(tab)!.filter((r) => r[0] === "Alice SCB 0123456789")).toHaveLength(1);
    expect(store.get(tab)!.some((r) => r[0] === "")).toBe(true);
  }
  expect(store.get("Slip Account Mapping")).toHaveLength(2);
  expect(store.get("Slip Account Mapping")![1]!.slice(0, 4)).toEqual(["6789", "Alice SCB 0123456789", "SCB", "0123456789"]);
  expect(store.get(today)!.at(-1)![2]).toBe("12.34");
});
it("restores only the selected current closure and retains earlier periods", async () => {
  const old = ["Alice SCB 0123456789", "SCB", "0123456789", "5", "29/10/69", "Alice SCB", "[]", "30/10/69", "Alice SCB 0123456789"];
  const current = ["Alice SCB 0123456789", "SCB", "0123456789", "12.34", "31/10/69", "Alice SCB", "[]"];
  store.set(CLOSED_ACCOUNTS_TAB, [old, current]);
  const k = key();
  await expect(restoreClosedAccount({ key: k, number: "0123456789" })).rejects.toThrow("หลายรอบ");
  expect(mocks.sheetsFetch).not.toHaveBeenCalled();
  await restoreClosedAccount({ key: k, closedOn: "31/10/69", number: "0123456789" });
  expect(store.get(CLOSED_ACCOUNTS_TAB)![0]).toEqual(old);
  expect(store.get(CLOSED_ACCOUNTS_TAB)![1]![7]).toBe(today);
  expect(store.get(today)![1]![2]).toBe("12.34");
});
