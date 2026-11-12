import { beforeEach, expect, it, vi } from "vitest";
vi.mock("./google-auth.server", () => ({ googleSheetsHeaders: vi.fn(async () => ({})) }));
vi.mock("./active-account-options.server", () => ({ prepareActiveOptions: vi.fn(async () => []) }));
import { prepareActiveOptions } from "./active-account-options.server";
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
});
it("creates a daily tab and immutable local dropdowns in one atomic request", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ sheets: [{ properties: { title: "ต้นฉบับ", sheetId: 1 } }] }),
    })
    .mockResolvedValueOnce({ ok: true, json: async () => ({}) });
  vi.stubGlobal("fetch", fetch);
  const { ensureTab } = await import("./sheets.server");
  expect(await ensureTab("13/11/69")).toBe(true);
  const body = JSON.parse(fetch.mock.calls[1]![1].body);
  expect(body.requests).toHaveLength(6);
  expect(body.requests[0].duplicateSheet.newSheetName).toBe("13/11/69");
  expect(JSON.stringify(body.requests.slice(1))).toContain("daykey,691113");
  expect(JSON.stringify(body.requests.slice(1))).not.toContain("TODAY()");
  expect(JSON.stringify(body.requests.slice(1))).toContain("'13/11/69'!$AK");
  vi.unstubAllGlobals();
});
it("existing day does not mutate or reconfigure history", async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue({
      ok: true,
      json: async () => ({ sheets: [{ properties: { title: "11/11/69", sheetId: 1 } }] }),
    });
  vi.stubGlobal("fetch", fetch);
  const { ensureTab } = await import("./sheets.server");
  expect(await ensureTab("11/11/69")).toBe(false);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(prepareActiveOptions).not.toHaveBeenCalled();
  vi.unstubAllGlobals();
});
