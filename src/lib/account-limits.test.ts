import { describe, expect, it } from "vitest";
import {
  accountLimitKey,
  accountLimitUsage,
  limitBaht,
  parseAccountLimits,
  readAccountLimits,
} from "./account-limits";

const record = (realname: string, bankaccount = "0123456789") => ({
  bankname: "bbl",
  bankaccount,
  realname,
  amount: "999999",
  password: "unused",
});
describe("account limits", () => {
  it.each([
    ["Alice (1)", 10000],
    ["Alice ( 10 ) ", 100000],
    ["Alice(200)", 2000000],
    ["Alice (2.5)", 25000],
  ])("converts %s using ten-thousand-baht units", (name, baht) => {
    const r = parseAccountLimits(JSON.stringify({ data: [record(name)] }));
    expect(limitBaht(r.entries[0]!.units)).toBe(baht);
    expect(r.entries[0]!.number).toBe("0123456789");
    expect(r.entries[0]).not.toHaveProperty("password");
    expect(r.entries[0]).not.toHaveProperty("amount");
  });
  it("never guesses a missing limit or trailing digit", () => {
    const r = parseAccountLimits(
      JSON.stringify({ data: [record("Alice"), record("Bob 5", "0223456789")] }),
    );
    expect(r.entries).toHaveLength(0);
    expect(r.missing).toHaveLength(2);
  });
  it("supports an escaped JSON payload", () => {
    expect(
      parseAccountLimits(JSON.stringify(JSON.stringify({ data: [record("Alice (5)")] })))
        .entries[0]!.units,
    ).toBe(5);
  });
  it("deduplicates identical limits and rejects conflicting limits", () => {
    expect(
      parseAccountLimits(JSON.stringify([record("Alice (5)"), record("Alice (5)")])).entries,
    ).toHaveLength(1);
    expect(() =>
      parseAccountLimits(JSON.stringify([record("Alice (5)"), record("Alice (10)")])),
    ).toThrow("ขัดแย้ง");
  });
  it.each([
    "{",
    "{}",
    JSON.stringify([record("Alice (0)")]),
    JSON.stringify([record("Alice (5)", "x01234")]),
  ])("rejects malformed limits: %s", (text) => {
    expect(() => parseAccountLimits(text)).toThrow();
  });
  it("keys by bank and full account, not name or last four digits", () => {
    expect(accountLimitKey("bbl", "012-345-6789")).toBe("BBL:0123456789");
    expect(accountLimitKey("scb", "0123456789")).not.toBe(accountLimitKey("bbl", "0123456789"));
  });
  it("loads only valid stored limits and ignores a stale derived amount", () => {
    const map = readAccountLimits([
      ["BBL", "0123456789", "5", "999"],
      ["BBL", "123", "5"],
      ["BBL", "0223456789", "NaN"],
    ]);
    expect([...map]).toEqual([["BBL:0123456789", 50000]]);
  });
  it("counts outgoing transfers and cash withdrawals without changing stored signs", () => {
    const account = { moved: -30000, withdrawn: -10000, limit: 50000 };
    expect(accountLimitUsage(account)).toEqual({
      used: 40000,
      limit: 50000,
      remaining: 10000,
      excess: 0,
      percent: 80,
    });
    expect(account.moved).toBe(-30000);
  });
  it("caps the bar and shows excess rather than a negative remaining limit", () => {
    expect(accountLimitUsage({ moved: -60000, withdrawn: -5000, limit: 50000 })).toEqual({
      used: 65000,
      limit: 50000,
      remaining: 0,
      excess: 15000,
      percent: 100,
    });
    expect(accountLimitUsage({ moved: 1000, withdrawn: 0 }).limit).toBeNull();
    expect(accountLimitUsage({ moved: 0, withdrawn: 0, limit: 0 }).limit).toBeNull();
  });
});
