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
  it.each([
    [0, "bg-green-500"],
    [60, "bg-green-500"],
    [60.1, "bg-yellow-400"],
    [90, "bg-yellow-400"],
    [90.1, "bg-red-500"],
    [100, "bg-red-500"],
    [120, "bg-red-500"],
  ])("colors the usage bar correctly at %s%%", (percent, color) => {
    render(<MasterAccounts accounts={[{ ...account, limit: 10000, moved: -percent * 100, withdrawn: 0 }]} />);
    expect(screen.getByRole("progressbar").firstElementChild).toHaveClass(color);
  });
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
  it("puts over-limit accounts first and sorts by ratio rather than outgoing amount", () => {
    const entries = [
      { ...account, row: 2, name: "Large", limit: 200000, moved: -100000, withdrawn: 0 },
      { ...account, row: 3, name: "Near", limit: 10000, moved: -9000, withdrawn: 0 },
      { ...account, row: 4, name: "Full", limit: 10000, moved: -10000, withdrawn: 0 },
      { ...account, row: 5, name: "Over", limit: 10000, moved: -15000, withdrawn: 0 },
      { ...account, row: 6, name: "Unknown", limit: null },
    ];
    render(<MasterAccounts accounts={entries} />);
    expect(screen.getAllByRole("progressbar").map((e) => e.getAttribute("aria-label"))).toEqual([
      "ใช้วงเงิน Over",
      "ใช้วงเงิน Full",
      "ใช้วงเงิน Near",
      "ใช้วงเงิน Large",
    ]);
    expect(screen.getByText("ใช้แล้ว 150.0%")).toBeInTheDocument();
    expect(entries[0]!.name).toBe("Large");
    expect(
      screen.getByText("Unknown").compareDocumentPosition(screen.getByText("Large")) &
        Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy();
  });
});
