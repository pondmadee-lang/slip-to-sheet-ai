import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  batchGet: vi.fn(),
  sheetsFetch: vi.fn(),
  listTabs: vi.fn(),
  chain: Promise.resolve() as Promise<unknown>,
}));
vi.mock("./sheets.server", () => ({
  ...mocks,
  rng: (t: string, r: string) => `${t}!${r}`,
  serialize: <T>(fn: () => Promise<T>) => {
    const run = mocks.chain.then(fn, fn);
    mocks.chain = run.catch(() => {});
    return run;
  },
}));
import { deleteAccountSafely, renameAccountSafely } from "./account-mutations.server";
import { accountMutationSnapshot } from "./account-mutation-snapshot";
import { tabNameFor } from "./ledger";
const day = tabNameFor(),
  oldName = "Fixture SCB 0123456789",
  newName = "Renamed SCB 0123456789";
const row = () => [
  oldName,
  "SCB",
  "100",
  "20",
  "5",
  "-10",
  "-2",
  "-1",
  "0",
  "0",
  "0",
  "112",
  "",
  "",
];
let grids: Record<string, string[][]>, calls: number;
const tabs = [
  { title: "ต้นฉบับ", sheetId: 1 },
  { title: day, sheetId: 2 },
  { title: "Slip Account Mapping", sheetId: 3 },
  { title: "บัญชีปิดใช้งาน", sheetId: 4 },
];
const snapshot = () => accountMutationSnapshot(day, day, 2, row());
const input = () => ({
  person: "Renamed",
  bank: "SCB" as const,
  number: "0123456789",
  snapshot: snapshot(),
});
const cols = (s: string) => [...s].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
const gridKey = (t: string, col: number) =>
  t === day
    ? col >= 20
      ? "today"
      : "refs"
    : t === "ต้นฉบับ"
      ? "template"
      : t === "Slip Account Mapping"
        ? "mapping"
        : "closed";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.chain = Promise.resolve();
  calls = 0;
  grids = {
    today: [row(), ["Other BBL 9999999999", "BBL", "200"]],
    template: [row()],
    mapping: [["6789", oldName, "SCB", "0123456789"]],
    closed: [],
    refs: [
      [
        "User",
        "12:00",
        "REF:fixture",
        oldName,
        "ย้ายเงิน",
        "",
        "-10",
        oldName,
        "รับเงิน",
        "10",
        "",
        "สำเร็จ",
        "",
        "User",
        "12:00",
        oldName,
        "อื่นๆ",
        "detail",
        "2",
      ],
    ],
  };
  mocks.listTabs.mockResolvedValue(tabs);
  mocks.batchGet.mockImplementation(async (ranges: string[], fresh: boolean, render?: string) => {
    expect(fresh).toBe(true);
    calls++;
    return ranges.map((r) => {
      const [, title, firstCol, firstRow, lastCol, lastRow] = r.match(
        /^(.*)!([A-Z]+)(\d+):([A-Z]+)(\d+)$/,
      )!;
      const c = cols(firstCol!),
        key = gridKey(title!, c),
        g = grids[key]!;
      return structuredClone(
        g
          .slice(Number(firstRow) - 2, Math.min(Number(lastRow) - 1, g.length))
          .map((row) => row.slice(c - (c >= 20 ? 20 : 0), cols(lastCol!) - (c >= 20 ? 20 : 0) + 1)),
      );
    });
  });
  mocks.sheetsFetch.mockImplementation(async (path: string, init: { body: string }) => {
    expect(path).toBe(":batchUpdate");
    const requests = JSON.parse(init.body).requests;
    for (const { repeatCell: r } of requests) {
      expect(r.fields).toBe("userEnteredValue");
      const title = tabs.find((t) => t.sheetId === r.range.sheetId)!.title;
      const col = r.range.startColumnIndex,
        key = gridKey(title, col);
      const target = grids[key]![r.range.startRowIndex - 1]!;
      target[col - (col >= 20 ? 20 : 0)] = r.cell.userEnteredValue?.stringValue ?? "";
    }
    return {};
  });
});
it("renames today/template and exact D/H/P references in one atomic batch, not history/formulas/balances", async () => {
  const result = await renameAccountSafely(oldName, input());
  expect(result.name).toBe(newName);
  expect(grids["today"]![0]![0]).toBe(newName);
  expect(grids["template"]![0]![0]).toBe(newName);
  expect(grids["today"]![0]!.slice(1)).toEqual(row().slice(1));
  for (const c of [3, 7, 15]) expect(grids["refs"]![0]![c]).toBe(newName);
  expect(grids["refs"]![0]![9]).toBe("10");
  expect(grids["mapping"]![0]![1]).toBe(newName);
  expect(mocks.sheetsFetch).toHaveBeenCalledTimes(1);
  const requests = JSON.parse(mocks.sheetsFetch.mock.calls[0]![1].body).requests;
  expect(
    requests.every((r: { repeatCell: { range: { sheetId: number } } }) =>
      [1, 2, 3].includes(r.repeatCell.range.sheetId),
    ),
  ).toBe(true);
});
it("deletes only manual target cells, retains next row/array formulas, and does not auto-close", async () => {
  const other = structuredClone(grids["today"]![1]);
  await deleteAccountSafely(oldName, snapshot());
  for (const c of [0, 2, 4, 9, 10, 12]) expect(grids["today"]![0]![c]).toBe("");
  for (const c of [1, 3, 5, 6, 7, 8, 11, 13]) expect(grids["today"]![0]![c]).toBe(row()[c]);
  expect(grids["today"]![1]).toEqual(other);
  expect(grids["closed"]).toEqual([]);
  expect(grids["refs"]![0]![3]).toBe(oldName);
});
it("rejects stale row, stale balance, day rollover and old callers before writes", async () => {
  grids["today"]![0]![11] = "999";
  await expect(deleteAccountSafely(oldName, snapshot())).rejects.toThrow("เปลี่ยน");
  grids["today"]![0] = row();
  await expect(
    deleteAccountSafely(oldName, accountMutationSnapshot("01/01/60", day, 2, row())),
  ).rejects.toThrow("เปลี่ยน");
  await expect(deleteAccountSafely(oldName, "")).rejects.toThrow();
  expect(mocks.sheetsFetch).not.toHaveBeenCalled();
});
it("rejects duplicate target identity and changed closed status", async () => {
  grids["today"]!.push(["Other label SCB 0123456789", "SCB"]);
  await expect(renameAccountSafely(oldName, input())).rejects.toThrow("ซ้ำ");
  grids["today"]!.pop();
  grids["closed"] = [[oldName, "SCB", "0123456789", "112", day, "Fixture SCB", "[]"]];
  await expect(deleteAccountSafely(oldName, snapshot())).rejects.toThrow("ปิดใช้งาน");
  expect(mocks.sheetsFetch).not.toHaveBeenCalled();
});
it("allows a unique legacy name+bank with no number, without guessing an identity", async () => {
  const legacy = "Legacy SCB";
  grids["today"]![0]![0] = legacy;
  grids["template"]![0]![0] = legacy;
  grids["mapping"] = [["", legacy, "SCB"]];
  await deleteAccountSafely(legacy, accountMutationSnapshot(day, day, 2, grids["today"]![0]!));
  expect(grids["today"]![0]![0]).toBe("");
});
it("blocks unexpected formulas in affected cells", async () => {
  const originalRead = mocks.batchGet.getMockImplementation()!;
  mocks.batchGet.mockImplementation(async (...args: Parameters<typeof originalRead>) => {
    const result = await originalRead(...args);
    if (args[2] === "FORMULA") result[1][0][0] = '=CONCAT("Fixture SCB ","0123456789")';
    return result;
  });
  await expect(renameAccountSafely(oldName, input())).rejects.toThrow("สูตร");
  expect(mocks.sheetsFetch).not.toHaveBeenCalled();
});
it("fails closed when preflight changes before the write", async () => {
  const originalRead = mocks.batchGet.getMockImplementation()!;
  mocks.batchGet.mockImplementation(async (...args: Parameters<typeof originalRead>) => {
    if (calls === 2) grids["refs"]![0]![3] = "another operator changed this";
    return originalRead(...args);
  });
  await expect(renameAccountSafely(oldName, input())).rejects.toThrow("เปลี่ยน");
  expect(mocks.sheetsFetch).not.toHaveBeenCalled();
});
it("repeated delete is rejected and failed writes never report success", async () => {
  const r = await Promise.allSettled([
    deleteAccountSafely(oldName, snapshot()),
    deleteAccountSafely(oldName, snapshot()),
  ]);
  expect(r.map((x) => x.status)).toEqual(["fulfilled", "rejected"]);
  expect(mocks.sheetsFetch).toHaveBeenCalledTimes(1);
});

it.each(["today", "template"])("rejects missing or duplicate old name in %s", async (key) => {
  grids[key] = [];
  await expect(renameAccountSafely(oldName, input())).rejects.toThrow();
  grids[key] = [row(), row()];
  await expect(renameAccountSafely(oldName, input())).rejects.toThrow();
  expect(mocks.sheetsFetch).not.toHaveBeenCalled();
});
it("rejects missing closure registry or historical snapshot source", async () => {
  mocks.listTabs.mockResolvedValueOnce(tabs.filter((t) => t.title !== "บัญชีปิดใช้งาน"));
  await expect(deleteAccountSafely(oldName, snapshot())).rejects.toThrow();
  await expect(
    deleteAccountSafely(oldName, accountMutationSnapshot(day, "01/01/60", 2, row())),
  ).rejects.toThrow();
  expect(mocks.sheetsFetch).not.toHaveBeenCalled();
});
it("verifies each changed cell and reports uncertain readback without retrying", async () => {
  mocks.sheetsFetch.mockResolvedValue({}); // Simulate no mutation despite an accepted response.
  await expect(renameAccountSafely(oldName, input())).rejects.toThrow("ตรวจสอบไม่ตรง");
  expect(mocks.sheetsFetch).toHaveBeenCalledTimes(1);
});
it("does a fresh preflight for limit-only/no-name-change edits without rewriting account cells", async () => {
  await renameAccountSafely(oldName, { ...input(), person: "Fixture" });
  expect(mocks.batchGet).toHaveBeenCalledTimes(2);
  expect(mocks.sheetsFetch).not.toHaveBeenCalled();
});
it("write failure is propagated without claiming completion or automatic retry", async () => {
  mocks.sheetsFetch.mockRejectedValueOnce(new Error("failed write"));
  await expect(deleteAccountSafely(oldName, snapshot())).rejects.toThrow("failed write");
  expect(mocks.sheetsFetch).toHaveBeenCalledTimes(1);
});
