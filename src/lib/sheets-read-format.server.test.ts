import { afterEach, beforeEach, expect, it, vi } from "vitest";
vi.mock("./google-auth.server", () => ({ googleSheetsHeaders: async () => ({}) }));
beforeEach(() => { vi.resetModules(); });
afterEach(() => { vi.unstubAllGlobals(); });
it("keeps default read URL and supports fresh formula-aware reads", async () => {
  const fetch = vi.fn().mockImplementation(() => Promise.resolve(new Response(JSON.stringify({ valueRanges: [{ values: [["=1+1"]] }] }))));
  vi.stubGlobal("fetch", fetch);
  const { batchGet } = await import("./sheets.server");
  await batchGet(["Example!A1"]);
  expect(fetch.mock.calls[0]?.[0]).not.toContain("valueRenderOption");
  expect(await batchGet(["Example!A1"], true, "FORMULA")).toEqual([[["=1+1"]]]);
  expect(fetch.mock.calls[1]?.[0]).toContain("&valueRenderOption=FORMULA");
  await batchGet(["Example!A1"], true, "FORMULA");
  expect(fetch).toHaveBeenCalledTimes(3);
});
