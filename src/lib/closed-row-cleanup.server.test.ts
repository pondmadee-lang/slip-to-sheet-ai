import { afterEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ listTabs: vi.fn(), batchGet: vi.fn(), sheetsFetch: vi.fn() }));
vi.mock("./sheets.server", () => ({ ...m, serialize: (f: () => Promise<unknown>) => f(), rng: (t: string, r: string) => `${t}!${r}` }));
import { cleanupClosedRows } from "./closed-row-cleanup.server";
afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });
const name = "Test KBANK 1234567890";
const req = (key = "test") => new Request("https://worker", { method: "POST", headers: { Authorization: `Bearer ${key}` }, body: JSON.stringify({ name, number: "1234567890", closedOn: "02/11/69" }) });
const tabs = [{ title: "บัญชีปิดใช้งาน", sheetId: 1 }, { title: "ต้นฉบับ", sheetId: 2 }, { title: "01/11/69", sheetId: 3 }, { title: "02/11/69", sheetId: 4 }];
const reg = [name, "KBANK", "1234567890", "500.75", "02/11/69"];
const row = [name, "KBANK", "500.75", "0.00", "", "0.00", "0.00", "0.00", "0.00", "", "", "500.75"];
it("clears only active name and duplicate carry after closure, preserving registry and earlier day", async () => {
  vi.stubEnv("CLOSED_ROW_CLEANUP_SECRET", "test"); m.listTabs.mockResolvedValue(tabs);
  m.batchGet.mockResolvedValueOnce([[reg], [[name]], [row]]).mockResolvedValueOnce([[reg], [[]], [[]]]);
  const r = await cleanupClosedRows(req()); expect(await r.json()).toEqual({ ok: true, rows: 2, frozen: 500.75 });
  const updates = JSON.parse(m.sheetsFetch.mock.calls[0]![1].body).requests;
  expect(updates.map((x: any) => [x.updateCells.range.sheetId, x.updateCells.range.startColumnIndex])).toEqual([[2, 20], [4, 20], [4, 22]]);
});
it("does not clear an account with movements or a different carry", async () => {
  vi.stubEnv("CLOSED_ROW_CLEANUP_SECRET", "test"); m.listTabs.mockResolvedValue(tabs);
  m.batchGet.mockResolvedValue([[reg], [[name]], [[...row.slice(0, 2), "600", ...row.slice(3)]]]);
  await expect(cleanupClosedRows(req())).rejects.toThrow("unexpected balance"); expect(m.sheetsFetch).not.toHaveBeenCalled();
});
it("rejects unauthorized requests before accessing the sheet", async () => {
  vi.stubEnv("CLOSED_ROW_CLEANUP_SECRET", "test"); expect((await cleanupClosedRows(req("bad"))).status).toBe(401); expect(m.listTabs).not.toHaveBeenCalled();
});
