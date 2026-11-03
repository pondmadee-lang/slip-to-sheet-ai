import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ listTabs: vi.fn(), batchGet: vi.fn(), sheetsFetch: vi.fn() }));
vi.mock("./sheets.server", () => ({ ...mocks, serialize: (fn: () => Promise<unknown>) => fn(), rng: (t: string, r: string) => `${t}!${r}` }));
import { updateAccountTotals } from "./account-totals.server";
const input = { tab: "03/11/69", row: 7, name: "บัญชี ก", expectDeposit: "1,000.00", expectWithdraw: "-200.00", deposit: 1250.25, withdraw: 350.5 };
describe("per-account daily totals", () => {
  beforeEach(() => {
    vi.resetAllMocks(); mocks.listTabs.mockResolvedValue([{ title: input.tab }]);
    mocks.batchGet.mockResolvedValue([[[input.name, "", "", "", "", "", "", "", "", input.expectDeposit, input.expectWithdraw]]]);
  });
  it("changes only the selected day's AD/AE cells, storing withdrawals negative", async () => {
    await updateAccountTotals(input);
    expect(mocks.batchGet).toHaveBeenCalledWith(["03/11/69!U7:AE7"], true);
    expect(JSON.parse(mocks.sheetsFetch.mock.calls[0]![1].body)).toEqual({ valueInputOption: "RAW", data: [{ range: "'03/11/69'!AD7:AE7", values: [[1250.25, -350.5]] }] });
  });
  it.each(["account", "deposit", "withdraw"])("rejects a changed %s rather than overwriting stale data", async (field) => {
    const row = [input.name, "", "", "", "", "", "", "", "", input.expectDeposit, input.expectWithdraw];
    row[field === "account" ? 0 : field === "deposit" ? 9 : 10] = "changed";
    mocks.batchGet.mockResolvedValue([[row]]);
    await expect(updateAccountTotals(input)).rejects.toThrow("เปลี่ยนแล้ว"); expect(mocks.sheetsFetch).not.toHaveBeenCalled();
  });
  it("accepts zero totals and initially blank cells", async () => {
    mocks.batchGet.mockResolvedValue([[[input.name]]]);
    await updateAccountTotals({ ...input, expectDeposit: "", expectWithdraw: "", deposit: 0, withdraw: 0 });
    expect(JSON.parse(mocks.sheetsFetch.mock.calls[0]![1].body).data[0].values).toEqual([[0, 0]]);
  });
  it.each([{ deposit: -1 }, { withdraw: Infinity }, { deposit: 1.001 }, { tab: "ต้นฉบับ" }, { row: 1 }])("rejects invalid input %j", async (bad) => {
    await expect(updateAccountTotals({ ...input, ...bad })).rejects.toThrow(); expect(mocks.sheetsFetch).not.toHaveBeenCalled();
  });
  it("does not create a missing daily tab", async () => {
    mocks.listTabs.mockResolvedValue([]);
    await expect(updateAccountTotals(input)).rejects.toThrow("ไม่พบวันที่"); expect(mocks.sheetsFetch).not.toHaveBeenCalled();
  });
});
