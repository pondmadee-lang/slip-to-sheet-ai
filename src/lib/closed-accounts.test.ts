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
  it("names the registry row when a closure date is a serial instead of a displayed date", () => {
    const pad = Array.from({ length: 25 }, () => []);
    expect(() => readClosedAccounts([...pad, ["อรุณ ดวงจันทร์", "KBANK", "2363392000", "92.39", "25507", "อรุณ K+"]])).toThrow("แถว 27 อรุณ ดวงจันทร์");
  });
  it("accepts a displayed closure date and a same-day text reopen date", () => {
    const restored = ["ณัฐการ KKP 2093360807", "KKP", "2093360807", "0", "14/11/69", "ณัฐการ KKP", "[]", "14/11/69", "ณัฐการ KKP 2093360807"];
    expect(readClosedAccounts([["อรุณ ดวงจันทร์", "KBANK", "2363392000", "92.39", "31/10/69", "อรุณ K+"], restored])).toMatchObject([
      { name: "อรุณ ดวงจันทร์", closedOn: "31/10/69" },
      { name: "ณัฐการ KKP 2093360807", reopenedOn: "14/11/69", restoredName: "ณัฐการ KKP 2093360807" },
    ]);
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
  it("rejects overlapping closure periods even when their frozen amounts agree", () => {
    const first = [...registry()[0]!, "02/11/69", "Alice SCB 0123456789"];
    const second = [...registry()[0]!]; second[4] = "01/11/69";
    expect(() => readClosedAccounts([first, second])).toThrow("ซ้อนกัน");
  });
  it("counts at most one period per day after a later reclosure", () => {
    const first = [...registry()[0]!, "01/11/69", "Alice SCB 0123456789"];
    const second = [...registry("-5")[0]!]; second[4] = "02/11/69";
    const all = readClosedAccounts([first, second]);
    expect(closedDailySummary(headers, [], all, "31/10/69").closedNet).toBe(12.34);
    expect(closedDailySummary(headers, [], all, "01/11/69").closedNet).toBe(0);
    expect(closedDailySummary(headers, [], all, "02/11/69").closedNet).toBe(-5);
  });
});
