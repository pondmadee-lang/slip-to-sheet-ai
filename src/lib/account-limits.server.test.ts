import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  listTabs: vi.fn(),
  batchGet: vi.fn(),
  sheetsFetch: vi.fn(),
  claimRow: vi.fn(),
}));
vi.mock("./sheets.server", () => ({
  ...mocks,
  rng: (tab: string, range: string) => `${tab}!${range}`,
  serialize: (f: () => Promise<unknown>) => f(),
}));
import { importAccountLimits } from "./account-limits.server";
import { ACCOUNT_LIMITS_TAB } from "./account-limits";

const entries = [{ bank: "BBL", number: "0123456789", units: 5, displayName: "Alice" }];
let exists = false;
let stored: string[][] = [];
describe("persist account limits", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    exists = false;
    stored = [];
    mocks.listTabs.mockImplementation(async () => [
      { title: "ต้นฉบับ" },
      ...(exists ? [{ title: ACCOUNT_LIMITS_TAB }] : []),
    ]);
    mocks.batchGet.mockImplementation(async (ranges: string[]) =>
      ranges.map((range) => {
        if (range.startsWith("ต้นฉบับ!"))
          return [
            ["Alice BBL 0123456789", "BBL"],
            ["Bob SCB 0223456789", "SCB"],
          ];
        if (range.startsWith(`${ACCOUNT_LIMITS_TAB}!A2:`)) return stored.map((row) => [...row]);
        throw new Error(`Unexpected range ${range}`);
      }),
    );
    mocks.sheetsFetch.mockImplementation(async (path: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      if (path === ":batchUpdate") {
        expect(body.requests).toHaveLength(2);
        exists = true;
        stored = body.requests[1].updateCells.rows
          .slice(1)
          .map(
            (row: {
              values: { userEnteredValue: { stringValue?: string; numberValue?: number } }[];
            }) =>
              row.values.map((c) =>
                String(c.userEnteredValue.stringValue ?? c.userEnteredValue.numberValue),
              ),
          );
      } else {
        expect(path).toBe("/values:batchUpdate");
        expect(body.valueInputOption).toBe("RAW");
        for (const data of body.data) {
          expect(data.range).toMatch(/^'วงเงินบัญชี'!A\d+:G\d+$/);
          const row = Number(data.range.match(/!A(\d+)/)[1]);
          stored[row - 2] = data.values[0].map(String);
        }
      }
      return {};
    });
    mocks.claimRow.mockImplementation(
      async (o: {
        start: number;
        write: (row: number) => Promise<unknown>;
        mine: (row: string[]) => boolean;
      }) => {
        await o.write(o.start);
        expect(o.mine(stored[o.start - 2]!)).toBe(true);
        return o.start;
      },
    );
  });
  it("atomically creates metadata and preserves leading-zero account text", async () => {
    expect(await importAccountLimits(entries)).toEqual({ imported: 1 });
    expect(stored[0]!.slice(0, 4)).toEqual(["BBL", "0123456789", "5", "50000"]);
    expect(mocks.sheetsFetch).toHaveBeenCalledTimes(1);
  });
  it("reimport replaces the same account without duplicating rows", async () => {
    await importAccountLimits(entries);
    await importAccountLimits([{ ...entries[0]!, units: 10 }]);
    expect(stored).toHaveLength(1);
    expect(stored[0]![3]).toBe("100000");
    expect(mocks.claimRow).not.toHaveBeenCalled();
  });
  it("claims a new row when adding another account to an existing metadata tab", async () => {
    await importAccountLimits(entries);
    await importAccountLimits([
      { bank: "SCB", number: "0223456789", units: 2, displayName: "Bob" },
    ]);
    expect(stored).toHaveLength(2);
    expect(mocks.claimRow).toHaveBeenCalledTimes(1);
    expect(stored[0]![1]).toBe("0123456789");
  });
  it("rejects unmatched accounts before creating or writing a sheet", async () => {
    await expect(importAccountLimits([{ ...entries[0]!, number: "0999999999" }])).rejects.toThrow(
      "ไม่พบบัญชี",
    );
    expect(mocks.sheetsFetch).not.toHaveBeenCalled();
  });
  it("fails if readback cannot confirm the saved metadata", async () => {
    mocks.sheetsFetch.mockResolvedValue({});
    await expect(importAccountLimits(entries)).rejects.toThrow("วงเงินเปลี่ยน");
  });
});
