import { describe, expect, it, vi, beforeEach } from "vitest";
const mocks = vi.hoisted(() => ({ listTabs: vi.fn(), batchGet: vi.fn(), sheetsFetch: vi.fn(), claimRow: vi.fn() }));
vi.mock("./sheets.server", () => ({ ...mocks, serialize: (fn: () => Promise<unknown>) => fn(), rng: (tab: string, range: string) => `${tab}!${range}` }));
import { writeSummaryExtra } from "./summary-extras.server";
describe("summary storage isolation", () => {
  beforeEach(() => vi.resetAllMocks());
  it("creates a plain summary tab and never writes pending or account columns", async () => {
    mocks.listTabs.mockResolvedValue([{ title: "18/10/69" }]);
    mocks.batchGet.mockResolvedValue([[]]);
    mocks.claimRow.mockImplementation(async (opts) => { await opts.write(2); return 2; });
    await writeSummaryExtra({ tab: "18/10/69", total: 100, count: 1 });
    const bodies = mocks.sheetsFetch.mock.calls.map((call) => JSON.parse(call[1].body));
    expect(bodies[0].requests).toEqual([{ addSheet: { properties: { title: "ยอดเสริมสรุป" } } }]);
    expect(bodies[1].data).toEqual([{ range: "'ยอดเสริมสรุป'!A2:E2", values: [["18/10/69", "floating", 100, 1, expect.any(String)]] }]);
  });
  it("replaces the same day/kind without changing the other kind", async () => {
    mocks.listTabs.mockResolvedValue([{ title: "18/10/69" }, { title: "ยอดเสริมสรุป" }]);
    mocks.batchGet.mockResolvedValueOnce([[["18/10/69", "floating", "100", "1"], ["18/10/69", "creditCut", "50", "1"]]]).mockResolvedValueOnce([[["18/10/69", "floating", "200", "2"]]]);
    await writeSummaryExtra({ tab: "18/10/69", total: 200, count: 2 });
    expect(mocks.claimRow).not.toHaveBeenCalled();
    expect(JSON.parse(mocks.sheetsFetch.mock.calls[0]?.[1].body).data[0].range).toBe("'ยอดเสริมสรุป'!A2:E2");
  });
  it("re-importing the same SOS floating total overwrites instead of adding a second row", async () => {
    mocks.listTabs.mockResolvedValue([{ title: "16/10/69" }, { title: "ยอดเสริมสรุป" }]);
    mocks.batchGet.mockResolvedValueOnce([[["16/10/69", "floating", "680.03", "5"]]]).mockResolvedValueOnce([[["16/10/69", "floating", "680.03", "5"]]]);
    const r = await writeSummaryExtra({ tab: "16/10/69", total: 680.03, count: 5 });
    expect(r).toEqual({ tab: "16/10/69", row: 2, replaced: true });
    expect(mocks.claimRow).not.toHaveBeenCalled();
  });
});