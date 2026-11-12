import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./google-auth.server", () => ({ googleSheetsHeaders: async () => ({}) }));
vi.mock("./transaction-write", () => ({ checkedTransactionRow: (values: unknown[]) => values }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });

beforeEach(() => { vi.resetModules(); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("Sheets read cache", () => {
  it("deduplicates ordinary reads and expires them after the existing TTL", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(1000);
    const fetch = vi.fn().mockResolvedValue(json({ count: 1 }));
    vi.stubGlobal("fetch", fetch);
    const { sheetsFetch } = await import("./sheets.server");
    expect(await sheetsFetch("/values/registry")).toEqual({ count: 1 });
    expect(await sheetsFetch("/values/registry")).toEqual({ count: 1 });
    expect(fetch).toHaveBeenCalledTimes(1);
    now.mockReturnValue(61_001);
    fetch.mockResolvedValueOnce(json({ count: 2 }));
    expect(await sheetsFetch("/values/registry")).toEqual({ count: 2 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("does not keep a stale registry read that completes while a write is pending", async () => {
    const writeResponse = deferred<Response>();
    let value = "active";
    const fetch = vi.fn((_url: string, init?: RequestInit) => init?.method === "POST"
      ? writeResponse.promise : Promise.resolve(json({ state: value })));
    vi.stubGlobal("fetch", fetch);
    const { sheetsFetch } = await import("./sheets.server");
    const write = sheetsFetch("/values:batchUpdate", { method: "POST" });
    expect(await sheetsFetch("/values/registry")).toEqual({ state: "active" });
    value = "closed";
    writeResponse.resolve(json({ updated: true }));
    await write;
    expect(await sheetsFetch("/values/registry")).toEqual({ state: "closed" });
  });

  it("invalidates reads after an unsuccessful write response too", async () => {
    const writeResponse = deferred<Response>();
    let value = "before";
    const fetch = vi.fn((_url: string, init?: RequestInit) => init?.method === "POST"
      ? writeResponse.promise : Promise.resolve(json({ state: value })));
    vi.stubGlobal("fetch", fetch);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { sheetsFetch } = await import("./sheets.server");
    const write = sheetsFetch("/values:batchUpdate", { method: "POST" });
    const rejected = expect(write).rejects.toThrow("Google Sheets error [400]");
    expect(await sheetsFetch("/values/registry")).toEqual({ state: "before" });
    value = "recheck";
    writeResponse.resolve(json({ error: "bad request" }, 400));
    await rejected;
    expect(await sheetsFetch("/values/registry")).toEqual({ state: "recheck" });
  });

  it("a rejected old read cannot evict a newer read for the same path", async () => {
    const oldResponse = deferred<Response>();
    const fetch = vi.fn()
      .mockImplementationOnce(() => oldResponse.promise)
      .mockResolvedValueOnce(json({ updated: true }))
      .mockResolvedValueOnce(json({ state: "closed" }))
      .mockResolvedValue(json({ state: "closed" }));
    vi.stubGlobal("fetch", fetch);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { sheetsFetch } = await import("./sheets.server");
    const old = sheetsFetch("/values/registry");
    const rejected = expect(old).rejects.toThrow("Google Sheets error [400]");
    // Let the first request reach fetch before the mutation starts.
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await sheetsFetch("/values:batchUpdate", { method: "POST" });
    expect(await sheetsFetch("/values/registry")).toEqual({ state: "closed" });
    oldResponse.resolve(json({ error: "stale request failed" }, 400));
    await rejected;
    expect(await sheetsFetch("/values/registry")).toEqual({ state: "closed" });
    expect(fetch).toHaveBeenCalledTimes(3);
  });
});
