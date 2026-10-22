import { beforeEach, expect, test, vi } from "vitest";
const store = vi.hoisted(() => ({ rows: new Map<string, string[][]>(), writes: [] as { tab: string; values: (string | number)[] }[], names: new Map<string, string[][]>() }));
vi.mock("./sheets.server", () => ({
  rng: (tab: string, range: string) => `${tab}!${range}`,
  serialize: (() => { let chain = Promise.resolve<unknown>(undefined); return (fn: () => Promise<unknown>) => { const run = chain.then(fn, fn); chain = run.catch(() => {}); return run; }; })(),
  listTabs: async () => [...store.rows.keys()].map((title) => ({ title })),
  batchGet: async (ranges: string[]) => ranges.map((range) => { const [tab = "", cols] = range.split("!"); return cols === "U2:U534" ? store.names.get(tab) ?? [] : store.rows.get(tab) ?? []; }),
  claimRow: async (o: { start: number; write: (r: number) => Promise<unknown> }) => { await o.write(o.start); return o.start; },
  sheetsFetch: async (_: string, init: { body: string }) => {
    const data = JSON.parse(init.body).data[0];
    const tab = data.range.match(/^'([^']+)'/)?.[1] ?? "";
    store.writes.push({ tab, values: data.values[0] });
    return {};
  },
}));
import { addCrossDayPending } from "./ledger.server";
const name = "วาสนา KTB 4970679193";
const item = { xferDay: "2026-10-17", xferTime: "13:18", amount: 600.11, name, ref: "b-6621316" };
const run = (tab: string, extra = {}) => addCrossDayPending({ tab, author: "นำเข้าฝาก", items: [{ ...item, ...extra }] });
beforeEach(() => {
  store.rows.clear(); store.names.clear(); store.writes.length = 0;
  for (const day of [17, 18, 19, 20]) { const tab = `${day}/10/69`; store.rows.set(tab, []); store.names.set(tab, [[name]]); }
});
test("17th provisional +600.11 closes −600.11 only when the 20th completion is imported", async () => {
  await run("17/10/69");
  expect(store.writes.map((w) => [w.tab, w.values[5]])).toEqual([["17/10/69", 600.11]]);
  await run("17/10/69", { doneDay: "2026-10-20", doneTime: "00:13" });
  expect(store.writes).toHaveLength(1);
  await run("20/10/69", { doneDay: "2026-10-20", doneTime: "00:13" });
  expect(store.writes.map((w) => [w.tab, w.values[1], w.values[5]])).toEqual([["17/10/69", "13:18", 600.11], ["20/10/69", "00:13", -600.11]]);
  await run("20/10/69", { doneDay: "2026-10-20" });
  expect(store.writes).toHaveLength(2);
});
test("known completion on the 18th never writes a future negative while importing the 17th", async () => {
  await run("17/10/69", { doneDay: "2026-10-18" });
  expect(store.writes.map((w) => [w.tab, w.values[5]])).toEqual([["17/10/69", 600.11]]);
  await run("18/10/69", { doneDay: "2026-10-18" });
  expect(store.writes[1]?.values[5]).toBe(-600.11);
});
test("legacy detail keys are recognized without duplicating the 600.11 opening", async () => {
  store.rows.set("17/10/69", [["นำเข้าฝาก", "13:18", name, "โอนข้ามวัน", "ข้ามวัน b-6621316 โอน 17/10/69 เติม 18/10/69", "600.11"]]);
  await run("18/10/69", { doneDay: "2026-10-18" });
  expect(store.writes.map((w) => [w.tab, w.values[5]])).toEqual([["18/10/69", -600.11]]);
});
test("parallel reimports do not duplicate the opening", async () => {
  await Promise.all([run("17/10/69"), run("17/10/69")]);
  expect(store.writes).toHaveLength(1);
});
test("missing references and unmatched accounts are reported without writing", async () => {
  expect((await run("17/10/69", { ref: "" })).unresolved).toHaveLength(1);
  expect((await run("17/10/69", { name: "ไม่พบ" })).unresolved).toHaveLength(1);
  expect(store.writes).toHaveLength(0);
});
test("a changed amount for the same reference cannot close a different balance", async () => {
  await run("17/10/69");
  await expect(run("20/10/69", { doneDay: "2026-10-20", amount: 1000 })).rejects.toThrow("ยอดต่างจากเดิม");
  expect(store.writes).toHaveLength(1);
});