import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ listTabs: vi.fn(), batchGet: vi.fn(), sheetsFetch: vi.fn(), claimRow: vi.fn() }));
vi.mock("./sheets.server", () => ({ ...mocks, rng: (tab: string, range: string) => `${tab}!${range}`, serialize: (f: () => Promise<unknown>) => f() }));
import { importClosedAccounts } from "./closed-accounts.server";
import { CLOSED_ACCOUNTS_TAB } from "./closed-accounts";
const entry = { name: "Alice SCB 0123456789", bank: "SCB", number: "0123456789", net: 12.34, closedOn: "31/10/69", displayName: "Alice SCB", aliases: ["Alice SCB"] };
let stored: string[][], exists: boolean;
beforeEach(() => {
  vi.clearAllMocks(); stored = []; exists = false;
  mocks.listTabs.mockImplementation(async () => exists ? [{ title: CLOSED_ACCOUNTS_TAB }] : [{ title: "ต้นฉบับ" }]);
  mocks.batchGet.mockImplementation(async () => [stored]);
  mocks.sheetsFetch.mockImplementation(async (path: string, init: { body: string }) => {
    expect(path).toBe(":batchUpdate");
    const body = JSON.parse(init.body);
    expect(body.requests[0].addSheet.properties.title).toBe(CLOSED_ACCOUNTS_TAB);
    stored = body.requests[1].updateCells.rows.slice(1).map((r: { values: { userEnteredValue: { stringValue?: string; numberValue?: number } }[] }) => r.values.map((c) => String(c.userEnteredValue.stringValue ?? c.userEnteredValue.numberValue)));
    exists = true;
  });
});
it("creates only the metadata tab, preserves leading zeros, and safely repeats import", async () => {
  expect(await importClosedAccounts([entry])).toEqual({ count: 1, net: 12.34 });
  expect(stored[0]?.[2]).toBe("0123456789");
  await importClosedAccounts([entry]);
  expect(mocks.sheetsFetch).toHaveBeenCalledTimes(1);
  expect(mocks.claimRow).not.toHaveBeenCalled();
});
it("refuses a conflicting second import instead of silently changing the frozen balance", async () => {
  await importClosedAccounts([entry]);
  await expect(importClosedAccounts([{ ...entry, net: 100 }])).rejects.toThrow();
  expect(mocks.sheetsFetch).toHaveBeenCalledTimes(1);
});
