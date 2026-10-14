import { describe, expect, it } from "vitest";
import { matchAccount, parseCommand, resolveCode, tabNameFor, type MasterAccount } from "./ledger";

const acc = (row: number, name: string, code?: string): MasterAccount => {
  const [, bank = "", number = ""] = name.split(" ");
  return { row, name, bank, number, code, carry: 0, received: 0, cashIn: 0, moved: 0, withdrawn: 0, fee: 0, outstanding: 0, deposits: "", withdrawals: "", net: 0, status: "", group: "" };
};
const list = [acc(2, "สุกัญญา KBANK 2211233640", "3364"), acc(34, "ธเนศ SCB 1852306624")];

describe("ledger rules", () => {
  it("names the daily tab ววดดปป in Bangkok time (15 Oct 2026 → 151069)", () => {
    expect(tabNameFor(new Date("2026-10-14T22:30:00Z"))).toBe("151069");
  });
  it("parses U34 02.54 1000 as a 1,000 withdrawal at 02:54 from row 34", () => {
    expect(parseCommand("U34 02.54 1000")).toEqual({ kind: "withdraw", row: 34, time: "02:54", amount: 1000 });
  });
  it("parses 3955 10000 0992 as a 10,000 transfer", () => {
    expect(parseCommand("3955 10000 0992")).toEqual({ kind: "transfer", fromCode: "3955", toCode: "0992", amount: 10000, time: undefined });
  });
  it("matches a masked slip number through the 4-digit mapping code", () => {
    expect(matchAccount(list, { number: "xxx-x-x3364-x", bank: "กสิกรไทย" })?.row).toBe(2);
  });
  it("resolves a code by last 4 digits when no mapping code exists", () => {
    expect(resolveCode(list, "6624")?.row).toBe(34);
  });
});
