import { afterEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ listTabs: vi.fn(), batchGet: vi.fn(), sheetsFetch: vi.fn() }));
vi.mock("./sheets.server", () => ({ ...m, serialize: (f: () => Promise<unknown>) => f(), rng: (t: string, r: string) => `${t}!${r}` }));
import { correctSomrak } from "./somrak-correction.server";
afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });
const account = "ตัวอย่าง SCB 1234567890";
const req = (key = "test") => new Request("https://worker", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ name: account, number: "1234567890" }) });
const tabs = [{ title: "บัญชีปิดใช้งาน", sheetId: 1 }, { title: "ต้นฉบับ", sheetId: 2 }, { title: "01/11/69", sheetId: 3 }, { title: "05/11/69", sheetId: 4 }];
const registry = ["name", "SCB", "1234567890", "3935.50", "02/11/69", "", "[]", "05/11/69", account];
it("atomically clears reopening and only selected account names after checking balances", async () => {
  vi.stubEnv("SOMRAK_CORRECTION_SECRET", "test"); m.listTabs.mockResolvedValue(tabs);
  m.batchGet.mockResolvedValueOnce([[registry], [[account]], [[account, "SCB"]]]).mockResolvedValueOnce([[registry.slice(0, 7)], [[]], [[]]]);
  const result = await correctSomrak(req()); expect(await result.json()).toMatchObject({ ok: true, activeRowsCleared: 2 });
  const changes = JSON.parse(m.sheetsFetch.mock.calls[0]![1].body).requests;
  expect(changes.map((x: any) => x.updateCells.range.sheetId)).toEqual([1, 2, 4]);
  expect(changes.every((x: any) => x.updateCells.fields === "userEnteredValue")).toBe(true);
});
it("refuses to clear a row with a nonzero carry or an ambiguous amount", async () => {
  vi.stubEnv("SOMRAK_CORRECTION_SECRET", "test"); m.listTabs.mockResolvedValue(tabs);
  m.batchGet.mockResolvedValue([[registry], [[account]], [[account, "SCB", "10.00"]]]);
  await expect(correctSomrak(req())).rejects.toThrow("manual balance"); expect(m.sheetsFetch).not.toHaveBeenCalled();
});
it("requires authentication before reading sheets", async () => {
  vi.stubEnv("SOMRAK_CORRECTION_SECRET", "test"); expect((await correctSomrak(req("wrong"))).status).toBe(401); expect(m.listTabs).not.toHaveBeenCalled();
});
