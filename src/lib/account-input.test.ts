import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ACCOUNT_BANKS, accountInput } from "./account-input";

describe("account form and server bank contract", () => {
  it.each(ACCOUNT_BANKS)("accepts %s for both account creation and editing", (bank) => {
    const input = { person: "Test", bank, number: "0123456789" };
    expect(accountInput.parse(input).number).toBe("0123456789");
    const edit = accountInput.extend({ oldName: z.string().min(1).max(200) });
    expect(edit.parse({ ...input, oldName: `Test ${bank}` }).bank).toBe(bank);
  });

  it("accepts adding a ten-digit number to a BBL account", () => {
    expect(accountInput.parse({ person: "Test", bank: "BBL", number: "1234567890" })).toEqual({
      person: "Test",
      bank: "BBL",
      number: "1234567890",
    });
  });

  it("keeps unknown banks and malformed account numbers invalid", () => {
    expect(
      accountInput.safeParse({ person: "Test", bank: "UNKNOWN", number: "1234567890" }).success,
    ).toBe(false);
    expect(accountInput.safeParse({ person: "Test", bank: "BBL", number: "123abc" }).success).toBe(
      false,
    );
  });
});
