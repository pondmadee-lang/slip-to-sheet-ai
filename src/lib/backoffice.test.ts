import { describe, expect, it } from "vitest";
import { aggregate, guessKind } from "./backoffice";
import type { MasterAccount } from "./ledger";

const acc = (row: number, name: string): MasterAccount => {
  const [, bank = "", number = ""] = name.split(" ");
  return { row, name, bank, number, carry: 0, received: 0, cashIn: 0, moved: 0, withdrawn: 0, fee: 0, outstanding: 0, deposits: "", withdrawals: "", net: 0, status: "", group: "" } as MasterAccount;
};
const accounts = [acc(2, "อัครพล BBL 0988423331"), acc(3, "สุกัญญา KBANK 2211233640")];
const p = {
  title: "รายการถอน",
  headers: ["Datetime", "Username", "โอนจากธนาคาร", "ยอดโอนได้"],
  rows: [
    ["x", "a", "BBL/อัครพล กันธา ( 2 )/0988423331", "200.00"],
    ["x", "b", "BBL/อัครพล กันธา ( 2 )/0988423331", "1,500.00"],
    ["x", "c", "kbank/สุกัญญา พันพึ่ง 5/2211233640", "1,600.00"],
    ["x", "d", "BBL/ใครไม่รู้/1111111111", "50.00"],
  ],
};

describe("back-office aggregate", () => {
  it("sums per account by account number", () => {
    const r = aggregate(p, accounts);
    expect(r.totals.find((t) => t.name.startsWith("อัครพล"))?.amount).toBe(1700);
    expect(r.totals.find((t) => t.name.startsWith("สุกัญญา"))?.amount).toBe(1600);
  });
  it("reports unknown accounts", () => {
    expect(aggregate(p, accounts).unmatched).toEqual([{ cell: "BBL/ใครไม่รู้/1111111111", amount: 50 }]);
  });
  it("guesses withdraw page from title", () => {
    expect(guessKind("Matching รายการถอน")).toBe("withdraw");
    expect(guessKind("รายการเติมเงิน")).toBe("deposit");
  });
});

describe("deposit page format", () => {
  it("reads 'to:bank number/name' cells", () => {
    const d = { title: "รายการธนาคาร", headers: ["ID", "Amount", "To"], rows: [
      ["1", "49.29", "to:kbank 2211233640/สุกัญญา (5)"],
      ["2", "100.71", "to:kbank 2211233640/สุกัญญา (5)"],
    ] };
    expect(aggregate(d, accounts).totals[0]?.amount).toBe(150);
  });
});
