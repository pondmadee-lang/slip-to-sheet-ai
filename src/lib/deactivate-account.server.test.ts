import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ listTabs: vi.fn(), batchGet: vi.fn(), sheetsFetch: vi.fn(), claimRow: vi.fn() }));
vi.mock("./sheets.server", () => ({ ...mocks, rng: (tab: string, range: string) => `${tab}!${range}`, serialize: (fn: () => Promise<unknown>) => fn() }));
import { deactivateAccount } from "./deactivate-account.server";
import { CLOSED_ACCOUNTS_TAB, closedDailySummary, readClosedAccounts } from "./closed-accounts";
const day = "01/11/69", name = "Fixture SCB 0123456789";
const input = () => ({ name, bank: "SCB", day, expectedNet: -12.34 });
let registry: string[][], grid: string[][];
beforeEach(() => {
  vi.clearAllMocks(); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-11-01T05:00:00Z"));
  registry = []; grid = [[name, "SCB", "100", "", "", "", "", "", "", "", "", "-12.34"]];
  mocks.listTabs.mockResolvedValue([{ title: day }, { title: CLOSED_ACCOUNTS_TAB }]);
  mocks.batchGet.mockImplementation(async (ranges: string[]) => ranges.map((r) => structuredClone(r.startsWith(CLOSED_ACCOUNTS_TAB) ? registry : grid)));
  mocks.claimRow.mockImplementation(async (p: { start: number; write: (row: number) => Promise<unknown>; mine: (r: string[]) => boolean }) => {
    await p.write(p.start); expect(p.mine(registry[p.start - 2]!)).toBe(true); return p.start;
  });
  mocks.sheetsFetch.mockImplementation(async (path: string, init: { body: string }) => {
    expect(path).toBe("/values:batchUpdate");
    const body = JSON.parse(init.body); expect(body.valueInputOption).toBe("RAW");
    expect(body.data).toHaveLength(1);
    const write = body.data[0]; expect(write.range).toMatch(new RegExp(`^'${CLOSED_ACCOUNTS_TAB}'!A\\d+:I\\d+$`));
    registry[Number(write.range.match(/!A(\d+)/)[1]) - 2] = write.values[0].map(String);
  });
});
afterEach(() => vi.useRealTimers());
it("moves signed net once, preserves all original daily cells, and retries without another write", async () => {
  const before = structuredClone(grid);
  expect(await deactivateAccount(input())).toMatchObject({ net: -12.34, alreadyClosed: false });
  expect(grid).toEqual(before); expect(registry[0]?.[2]).toBe("0123456789");
  const summary = closedDailySummary([{ column: "U" }, { column: "V" }, { column: "AF" }], grid.map((r) => ({ values: [r[0]!, r[1]!, r[11]!] })), readClosedAccounts(registry), day);
  expect(summary).toMatchObject({ activeRows: [], activeNet: 0, closedNet: -12.34, totalNet: -12.34 });
  expect(await deactivateAccount(input())).toMatchObject({ alreadyClosed: true });
  expect(mocks.sheetsFetch).toHaveBeenCalledTimes(1);
});
it.each(["#REF!", "", "NaN", "Infinity"])("refuses invalid AF %s with no writes", async (amount) => {
  grid[0]![11] = amount; await expect(deactivateAccount(input())).rejects.toThrow("ยอดสุทธิ"); expect(mocks.sheetsFetch).not.toHaveBeenCalled();
});
it("rejects stale balance, stale day, missing today, and duplicate identities", async () => {
  await expect(deactivateAccount({ ...input(), expectedNet: 0 })).rejects.toThrow("ยอดสุทธิเปลี่ยน");
  await expect(deactivateAccount({ ...input(), day: "31/10/69" })).rejects.toThrow("วันที่เปลี่ยน");
  grid.push([...grid[0]!]); await expect(deactivateAccount(input())).rejects.toThrow("หลายแถว");
  mocks.listTabs.mockResolvedValue([{ title: CLOSED_ACCOUNTS_TAB }]); await expect(deactivateAccount(input())).rejects.toThrow("แท็บวันนี้");
  expect(mocks.sheetsFetch).not.toHaveBeenCalled();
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
  mocks.claimRow.mockImplementation(async (p: { write: (row: number) => Promise<unknown> }) => { grid[0]![11] = "99"; await p.write(2); });
  await expect(deactivateAccount(input())).rejects.toThrow("ข้อมูลเปลี่ยน"); expect(mocks.sheetsFetch).not.toHaveBeenCalled();
});
