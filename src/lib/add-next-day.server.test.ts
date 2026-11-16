import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ listTabs: vi.fn(), batchGet: vi.fn(), sheetsFetch: vi.fn(), ensureTab: vi.fn() }));
vi.mock("./sheets.server", () => ({ ...mocks, serialize: (fn: () => Promise<unknown>) => fn(), rng: (tab: string, range: string) => `${tab}!${range}` }));

import { addNextDay, carryForward } from "./admin.server";

describe("add next day without closing or carrying", () => {
  beforeEach(() => vi.resetAllMocks());

  it("creates the day after the latest tab with opening balance left empty", async () => {
    mocks.listTabs.mockResolvedValue([{ title: "ต้นฉบับ" }, { title: "14/11/69" }]);
    mocks.ensureTab.mockResolvedValue(true);
    await expect(addNextDay()).resolves.toEqual({ name: "15/11/69", created: true });
    expect(mocks.ensureTab).toHaveBeenCalledTimes(1);
    expect(mocks.ensureTab).toHaveBeenCalledWith("15/11/69");
    expect(mocks.batchGet).not.toHaveBeenCalled();
    expect(mocks.sheetsFetch).toHaveBeenCalledTimes(1);
    expect(mocks.sheetsFetch.mock.calls[0]?.[0]).toBe("/values:batchClear");
    expect(JSON.parse(mocks.sheetsFetch.mock.calls[0]?.[1].body)).toEqual({ ranges: ["'15/11/69'!W2:W534"] });
  });

  it("crosses month and year boundaries and does not write carried amounts", async () => {
    mocks.listTabs.mockResolvedValue([{ title: "31/12/69" }]);
    mocks.ensureTab.mockResolvedValue(true);
    await expect(addNextDay()).resolves.toEqual({ name: "01/01/70", created: true });
    expect(mocks.sheetsFetch.mock.calls[0]?.[0]).toBe("/values:batchClear");
    expect(JSON.parse(mocks.sheetsFetch.mock.calls[0]?.[1].body)).toEqual({ ranges: ["'01/01/70'!W2:W534"] });
  });

  it("does not duplicate or clear opening balances when the next tab already exists", async () => {
    mocks.listTabs.mockResolvedValue([{ title: "31/10/69" }, { title: "01/11/69" }]);
    mocks.ensureTab.mockResolvedValue(false);
    await expect(addNextDay()).resolves.toEqual({ name: "02/11/69", created: false });
    expect(mocks.ensureTab).toHaveBeenCalledWith("02/11/69");
    expect(mocks.sheetsFetch).not.toHaveBeenCalled();
  });

  it("treats a second press that loses the create race as the existing tab", async () => {
    mocks.listTabs
      .mockResolvedValueOnce([{ title: "16/11/69" }])
      .mockResolvedValueOnce([{ title: "16/11/69" }, { title: "17/11/69" }]);
    mocks.ensureTab.mockRejectedValue(new Error('Google Sheets error [400]: A sheet with the name "17/11/69" already exists.'));
    await expect(addNextDay()).resolves.toEqual({ name: "17/11/69", created: false });
    expect(mocks.sheetsFetch).not.toHaveBeenCalled();
    expect(mocks.batchGet).not.toHaveBeenCalled();
  });

  it("does not hide a real sheet failure as an existing tab", async () => {
    mocks.listTabs.mockResolvedValue([{ title: "16/11/69" }]);
    mocks.ensureTab.mockRejectedValue(new Error("ไม่พบแท็บ ต้นฉบับ"));
    await expect(addNextDay()).rejects.toThrow("ต้นฉบับ");
    expect(mocks.sheetsFetch).not.toHaveBeenCalled();
  });
});

describe("carry forward onto a tab created with empty opening balances", () => {
  beforeEach(() => vi.resetAllMocks());

  it("copies the previous day's net into W even when today's W was left blank", async () => {
    mocks.listTabs.mockResolvedValue([{ title: "14/11/69" }, { title: "15/11/69" }]);
    const previous = ["Alice SCB 1", "SCB", "", "", "", "", "", "", "", "", "", "1,500.50"];
    const blankNet = ["Bob KBANK 2", "KBANK", "", "", "", "", "", "", "", "", "", ""];
    mocks.batchGet.mockResolvedValue([[previous, blankNet], [["Alice SCB 1"], ["Bob KBANK 2"], ["New SCB 3"]]]);
    await expect(carryForward("15/11/69")).resolves.toEqual({
      from: "14/11/69",
      to: "15/11/69",
      matched: 1,
      missing: ["Bob KBANK 2", "New SCB 3"],
    });
    expect(mocks.batchGet).toHaveBeenCalledWith(["14/11/69!U2:AF534", "15/11/69!U2:U534"]);
    expect(JSON.parse(mocks.sheetsFetch.mock.calls[0]?.[1].body)).toEqual({
      valueInputOption: "USER_ENTERED",
      data: [{ range: "'15/11/69'!W2:W4", values: [["1500.50"], [""], [""]] }],
    });
  });
});
