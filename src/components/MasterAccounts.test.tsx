import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { MasterAccount } from "@/lib/ledger";
import { MasterAccounts } from "./MasterAccounts";

const account: MasterAccount = {
  row: 2,
  name: "Alice BBL 0123456789",
  bank: "BBL",
  number: "0123456789",
  carry: 0,
  received: 0,
  cashIn: 0,
  moved: -30000,
  withdrawn: -10000,
  fee: 0,
  outstanding: 0,
  deposits: "",
  withdrawals: "",
  net: 0,
  status: "",
  group: "",
  limit: 50000,
};
afterEach(cleanup);
describe("MasterAccounts limits", () => {
  it("shows the limit and remaining budget on the existing card", () => {
    render(<MasterAccounts accounts={[account]} />);
    expect(screen.getByText("50,000.00")).toBeInTheDocument();
    expect(screen.getByText("เหลือ 10,000.00")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "40000");
  });
  it("warns when movement exceeds the limit without overflowing the bar", () => {
    render(<MasterAccounts accounts={[{ ...account, moved: -60000 }]} />);
    expect(screen.getByText("เกินวงเงิน 20,000.00")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50000");
  });
  it("leaves missing limits unconfigured", () => {
    render(<MasterAccounts accounts={[{ ...account, limit: null }]} />);
    expect(screen.getByText("ยังไม่กำหนด")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });
});
