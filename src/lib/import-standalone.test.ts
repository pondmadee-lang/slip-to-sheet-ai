import { beforeEach, describe, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ rows: [] as (string | number)[][], accountWrites: [] as string[] }));
vi.mock("./sheets.server", () => ({
  rng: (tab: string, range: string) => `'${tab}'!${range}`,
  listTabs: async () => [{ title: "16/10/69" }],
  serialize: async (fn: () => Promise<unknown>) => fn(),
  batchGet: async (ranges: string[]) => ranges.map((range) => {
    if (range.includes("U2:U")) return [["บัญชี A"]];
    const match = range.match(/N(\d+):S(\d+)/);
    if (!match) return [];
    return mock.rows.slice(Number(match[1]) - 2, Number(match[2]) - 1).map((r) => [...r]);
  }),
  sheetsFetch: async (path: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    if (path === "/values:batchClear") for (const range of body.ranges) {
      const match = range.match(/N(\d+):S/);
      if (match) mock.rows[Number(match[1]) - 2] = [];
    }
    if (path === "/values:batchUpdate") for (const update of body.data) {
      if (/!(AD|AE)/.test(update.range)) mock.accountWrites.push(update.range);
      const match = update.range.match(/N(\d+):S/);
      if (match) mock.rows[Number(match[1]) - 2] = [...update.values[0]];
    }
    return {};
  },
  claimRow: async (options: { start: number; write: (row: number) => Promise<void>; mine: (row: (string | number)[]) => boolean }) => {
    await options.write(options.start);
    if (!options.mine(mock.rows[options.start - 2] ?? [])) throw new Error("readback failed");
    return options.start;
  },
}));
import { clearDepWd, writeDepWd } from "./admin.server";
import { floatingTotal, isImportedFloating } from "./pending";

describe("imported SOS sheet writes", () => {
  const manual = ["ผู้ทำ", "10:00", "ฝากลอย", "ฝากลอย", "ด้วยมือ", 20];
  beforeEach(() => { mock.rows = [[...manual]]; mock.accountWrites = []; });
  it("floating-only import never writes bank deposit or withdrawal columns", async () => {
    await writeDepWd("floating", [], "16/10/69", undefined, 680.03);
    expect(mock.accountWrites).toEqual([]);
    expect(mock.rows.filter(isImportedFloating).map((r) => r[5])).toEqual([680.03]);
    expect(mock.rows[0]).toEqual(manual);
  });
  it("bank-only import preserves existing SOS total", async () => {
    await writeDepWd("floating", [], "16/10/69", undefined, 680.03);
    await writeDepWd("deposit", [{ name: "บัญชี A", amount: 70 }], "16/10/69");
    expect(mock.rows.filter(isImportedFloating).map((r) => r[5])).toEqual([680.03]);
    expect(mock.accountWrites).toEqual(["'16/10/69'!AD2:AD2"]);
  });
  it("saves 680.03 separately and repeated imports do not duplicate it", async () => {
    await writeDepWd("deposit", [], "16/10/69", undefined, 680.03);
    await writeDepWd("deposit", [], "16/10/69", undefined, 680.03);
    expect(mock.rows.filter(isImportedFloating)).toHaveLength(1);
    expect(mock.rows[0]).toEqual(manual);
    expect(mock.rows[1]).toEqual(["นำเข้า", "", "ฝากลอย", "ฝากลอย", "จากรายการเติมเงิน SOS", 680.03]);
    expect(floatingTotal(mock.rows.map((r) => ({ type: String(r[3]), amount: r[5] })))).toEqual({ total: 700.03, count: 2 });
  });
  it("replaces only the import-owned amount", async () => {
    await writeDepWd("deposit", [], "16/10/69", undefined, 680.03);
    await writeDepWd("deposit", [], "16/10/69", undefined, 100);
    expect(mock.rows[0]).toEqual(manual);
    expect(mock.rows.filter(isImportedFloating).map((r) => r[5])).toEqual([100]);
  });
  it("clearing deposits removes imported SOS but preserves manual floating", async () => {
    await writeDepWd("deposit", [], "16/10/69", undefined, 680.03);
    await clearDepWd("deposit", "16/10/69");
    expect(mock.rows.filter(isImportedFloating)).toHaveLength(0);
    expect(mock.rows[0]).toEqual(manual);
  });
  it("withdrawal clearing never removes imported SOS", async () => {
    await writeDepWd("deposit", [], "16/10/69", undefined, 680.03);
    await clearDepWd("withdraw", "16/10/69");
    expect(mock.rows.filter(isImportedFloating)).toHaveLength(1);
  });
});