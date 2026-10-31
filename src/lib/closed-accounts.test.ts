import { describe, expect, it } from "vitest";
import { closedDailySummary, isClosedAccount, readClosedAccounts } from "./closed-accounts";

const registry = (net = "12.34") => [["Alice SCB 0123456789", "SCB", "0123456789", net, "31/10/69", "Alice SCB", '["Alice SCB"]']];
const headers = [{ column: "U" }, { column: "V" }, { column: "AF" }];
describe("closed account daily totals", () => {
  it("replaces an existing AF row with its frozen balance, never adding it twice", () => {
    const rows = [{ values: ["Alice SCB 0123456789", "SCB", "999"] }, { values: ["Bob SCB 9876543210", "SCB", "100"] }];
    const r = closedDailySummary(headers, rows, readClosedAccounts(registry()), "31/10/69");
    expect(r.activeRows).toEqual([rows[1]]);
    expect(r).toMatchObject({ activeNet: 100, closedNet: 12.34, totalNet: 112.34 });
  });
  it("includes accounts already absent from daily rows on future days", () => {
    const r = closedDailySummary(headers, [], readClosedAccounts(registry()), "01/11/69");
    expect(r).toMatchObject({ closedNet: 12.34, totalNet: 12.34 });
  });
  it("leaves historical days before closure unchanged", () => {
    const rows = [{ values: ["Alice SCB 0123456789", "SCB", "22.50"] }];
    expect(closedDailySummary(headers, rows, readClosedAccounts(registry()), "30/10/69")).toMatchObject({ activeRows: rows, activeNet: 22.5, closedNet: 0, totalNet: 22.5 });
  });
  it("uses confirmed aliases and full account numbers, not guessed suffixes or other banks", () => {
    const closed = readClosedAccounts(registry());
    expect(isClosedAccount("Alice SCB", "SCB", closed)).toBe(true);
    expect(isClosedAccount("Renamed SCB 0123456789", "SCB", closed)).toBe(true);
    expect(isClosedAccount("Alice SCB 9999456789", "SCB", closed)).toBe(false);
    expect(isClosedAccount("Alice SCB", "KBANK", closed)).toBe(false);
  });
  it("deduplicates identical registry rows and retains signed closing balances", () => {
    const rows = registry("-12.34");
    expect(closedDailySummary(headers, [], readClosedAccounts([...rows, ...rows]), "31/10/69")).toMatchObject({ closedNet: -12.34, totalNet: -12.34 });
  });
  it("rejects conflicting duplicates, invalid amounts, and ambiguous aliases", () => {
    expect(() => readClosedAccounts([...registry(), ...registry("15")])).toThrow();
    expect(() => readClosedAccounts(registry("#REF!"))).toThrow();
    expect(() => readClosedAccounts([...registry(), ["Other SCB 1111111111", "SCB", "1111111111", "10", "31/10/69", "Other", '["Alice SCB"]']])).toThrow();
  });
  it("stops the frozen contribution on reopening day while preserving earlier closed days", () => {
    const closed = readClosedAccounts(registry().map((r) => [...r, "01/11/69", "Alice SCB 0123456789"]));
    expect(closedDailySummary(headers, [], closed, "31/10/69").closedNet).toBe(12.34);
    const rows = [{ values: ["Alice SCB 0123456789", "SCB", "12.34"] }];
    expect(closedDailySummary(headers, rows, closed, "01/11/69")).toMatchObject({ activeNet: 12.34, closedNet: 0, totalNet: 12.34 });
  });
});
