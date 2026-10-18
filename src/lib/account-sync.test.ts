import { describe, expect, it } from "vitest";
import { accountAppendRow, accountDailyTabs } from "./account-sync";
import { tabNameFor } from "./ledger";

describe("new account propagation", () => {
  it("includes October 1 through Bangkok October 18, not future or other-month tabs", () => {
    const days = Array.from({ length: 20 }, (_, i) => `${String(i + 1).padStart(2, "0")}/10/69`);
    expect(accountDailyTabs([...days, "30/09/69", "01/11/69", "ต้นฉบับ", "00/10/69"], "18/10/69")).toEqual(days.slice(0, 18));
  });
  it("uses Bangkok date at midnight rather than UTC date", () => {
    expect(accountDailyTabs(["17/10/69", "18/10/69", "19/10/69"], tabNameFor(new Date("2026-10-17T17:03:00Z")))).toEqual(["17/10/69", "18/10/69"]);
  });
  it("accepts legacy daily names", () => {
    expect(accountDailyTabs(["011069", "181069", "191069"], "18/10/69")).toEqual(["011069", "181069"]);
  });
  it("does not reuse a blank account row containing an old amount", () => {
    const rows = [["บัญชีเดิม"], ["", "", "1200"], []];
    expect(accountAppendRow(rows)).toBe(4);
    expect(rows[1]?.[2]).toBe("1200");
  });
});