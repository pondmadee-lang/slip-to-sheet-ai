import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  batchGet: vi.fn(),
  sheetsFetch: vi.fn(),
  writeRow: vi.fn(),
  listTabs: vi.fn(),
  claimRow: vi.fn(),
  ensureTab: vi.fn(),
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
import { deleteTx, updateTx } from "./admin.server";
import { deleteManualTx, editManualTx, listManual, loadState, save } from "./ledger.server";
import { transactionRowSnapshot, transactionSnapshotSchema } from "./transaction-snapshot";
const tab = "12/11/69";
const original = () => [
  "Operator",
  "12:30",
  "note",
  "Sender",
  "ย้ายเงิน",
  "",
  "-100",
  "Receiver",
  "รับเงิน",
  "100",
  "-1",
  "สำเร็จ",
];
let rows: Map<number, string[]>;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.chain = Promise.resolve();
  rows = new Map([
    [2, original()],
    [3, [...original(), ""]],
  ]);
  mocks.listTabs.mockResolvedValue([{ title: tab }]);
  mocks.ensureTab.mockResolvedValue(false);
  mocks.batchGet.mockImplementation(async (ranges: string[], fresh?: boolean) =>
    ranges.map((r) => {
      if (/!A\d+:L\d+/.test(r)) {
        const [, first, last] = r.match(/!A(\d+):L(\d+)/)!;
        const end = Math.min(Number(last), Math.max(...rows.keys()));
        return Array.from({ length: Math.max(0, end - Number(first) + 1) }, (_, i) => [
          ...(rows.get(Number(first) + i) ?? []),
        ]);
      }
      if (r.includes("!U2:"))
        return [
          ["Sender", "SCB"],
          ["Receiver", "SCB"],
        ];
      return [];
    }),
  );
  mocks.sheetsFetch.mockImplementation(async (path: string, init: { body: string }) => {
    expect(path).toBe("/values:batchClear");
    const ranges = JSON.parse(init.body).ranges as string[];
    for (const r of ranges) {
      const m = r.match(/!([AK])(\d+):([IL])(\d+)/)!;
      expect(m).not.toBeNull();
      expect(m[2]).toBe(m[4]);
      const row = rows.get(Number(m[2]))!;
      const start = m[1] === "A" ? 0 : 10,
        end = m[3] === "I" ? 8 : 11;
      for (let c = start; c <= end; c++) row[c] = "";
    }
    return {};
  });
  mocks.writeRow.mockResolvedValue(undefined);
  mocks.claimRow.mockImplementation(
    async (o: { start: number; write: (r: number) => Promise<unknown> }) => {
      await o.write(o.start);
      return o.start;
    },
  );
});
const edit = () => ({
  tab,
  row: 2,
  expect: transactionRowSnapshot(original()),
  kind: "transfer" as const,
  from: "Sender",
  to: "Receiver",
  amount: 150,
  time: "",
  author: "Operator",
});

it.each([0, 1, 2, 3, 4, 6, 7, 8, 10, 11])(
  "rejects changed field %i (including same author/amount but changed destination, note or time)",
  async (c) => {
    rows.get(2)![c] = "changed";
    await expect(updateTx(edit())).rejects.toThrow("ถูกเปลี่ยน");
    await expect(deleteTx(2, tab, edit().expect)).rejects.toThrow("ถูกเปลี่ยน");
    expect(mocks.writeRow).not.toHaveBeenCalled();
    expect(mocks.sheetsFetch).not.toHaveBeenCalled();
  },
);
it("uses an uncached full snapshot; ignores computed J and preserves original note/time when editing", async () => {
  rows.get(2)![9] = "new formula output";
  await updateTx(edit());
  expect(mocks.batchGet).toHaveBeenCalledWith([`${tab}!A2:L2`], true);
  expect(mocks.writeRow).toHaveBeenCalledWith(tab, 2, [
    "Operator",
    "12:30",
    "note",
    "Sender",
    "ย้ายเงิน",
    "",
    -150,
    "Receiver",
    "รับเงิน",
    "",
    "-",
    "สำเร็จ",
  ]);
});
it("deletes only the target's stored fields, preserves J and the following row, and repeat rejects", async () => {
  const next = [...rows.get(3)!];
  await deleteTx(2, tab, edit().expect);
  expect(rows.get(2)![9]).toBe("100");
  expect(rows.get(3)).toEqual(next);
  expect(mocks.sheetsFetch).toHaveBeenCalledTimes(1);
  await expect(deleteTx(2, tab, edit().expect)).rejects.toThrow("ถูกเปลี่ยน");
});
it("manual wrappers use one queue (no nested deadlock) and simultaneous delete is rejected", async () => {
  const result = await Promise.allSettled([
    deleteManualTx(tab, 2, edit().expect),
    deleteManualTx(tab, 2, edit().expect),
  ]);
  expect(result.map((r) => r.status)).toEqual(["fulfilled", "rejected"]);
  expect(mocks.sheetsFetch).toHaveBeenCalledTimes(1);
  rows.set(2, original());
  await expect(editManualTx(edit())).resolves.toMatchObject({ row: 2, tab });
});
it.each(["", "not-a-day", "ต้นฉบับ"])(
  "rejects invalid tab %s rather than falling back to today",
  async (bad) => {
    await expect(deleteTx(2, bad, edit().expect)).rejects.toThrow();
    expect(mocks.batchGet).not.toHaveBeenCalled();
    expect(mocks.sheetsFetch).not.toHaveBeenCalled();
  },
);
it("requires a complete snapshot, including old callers without one", async () => {
  expect(transactionSnapshotSchema.safeParse(undefined).success).toBe(false);
  await expect(updateTx({ ...edit(), expect: undefined as unknown as string })).rejects.toThrow();
  expect(mocks.batchGet).not.toHaveBeenCalled();
});
it("supports final row 534 without a backwards suffix range, and missing 535 fails closed", async () => {
  rows.set(534, original());
  await deleteTx(534, tab, edit().expect);
  expect(mocks.batchGet).toHaveBeenCalledWith([`${tab}!A534:L534`], true);
  await expect(deleteTx(535, tab, edit().expect)).rejects.toThrow("ถูกเปลี่ยน");
  expect(mocks.sheetsFetch).toHaveBeenCalledTimes(1);
});
it("readers skip cleared gaps and appending continues after last occupied row", async () => {
  await deleteTx(2, tab, edit().expect);
  const state = await loadState(tab, true);
  expect(state.transactions.map((t) => t.row)).toEqual([3]);
  expect((await listManual(tab)).items.map((t) => t.row)).toEqual([3]);
  await save({ kind: "withdraw", from: "Sender", amount: 10, author: "Operator" }, state, tab);
  expect(mocks.claimRow).toHaveBeenCalledWith(expect.objectContaining({ start: 4 }));
});
it("propagates write failure rather than reporting success", async () => {
  mocks.sheetsFetch.mockRejectedValueOnce(new Error("offline"));
  await expect(deleteTx(2, tab, edit().expect)).rejects.toThrow("offline");
});
it("rejects unrepresented column F rather than erasing unreviewed data", async () => {
  rows.get(2)![5] = "unreviewed";
  await expect(updateTx(edit())).rejects.toThrow("คอลัมน์ F");
  await expect(deleteTx(2, tab, edit().expect)).rejects.toThrow("คอลัมน์ F");
  expect(mocks.writeRow).not.toHaveBeenCalled();
  expect(mocks.sheetsFetch).not.toHaveBeenCalled();
});
