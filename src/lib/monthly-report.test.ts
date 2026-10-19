import { describe, expect, it } from "vitest";
import { monthlyReport, totalReport } from "./monthly-report";

const days = [
  { day: "16/10/69", deposit: 10000, withdraw: 8000, fee: 10, pending: -200, withdrawn: 1000 },
  { day: "17/10/69", deposit: 5000, withdraw: 6000, fee: 20, pending: 50, withdrawn: 2000 },
] as const;
const report = () => monthlyReport([...days], [{ day: days[0].day, total: 680.03 }], [{ day: days[0].day, total: 200 }]);
describe("replacement monthly report", () => {
  it("includes SOS deposits daily and monthly", () => {
    expect(report().rows[0]?.deposit).toBe(10680.03);
    expect(report().total.deposit).toBe(15680.03);
  });
  it("includes credit cuts in negative withdrawals daily and monthly", () => {
    expect(report().rows[0]?.withdraw).toBe(-8200);
    expect(report().total.withdraw).toBe(-14200);
  });
  it("profit is merged deposits minus merged outgoing withdrawals", () => {
    expect(report().rows[0]?.profit).toBe(2480.03);
    expect(report().rows[1]?.profit).toBe(-1000);
    expect(report().total.profit).toBe(1480.03);
  });
  it("combines negative fees with signed pending balances", () => {
    expect(report().rows[0]?.charges).toBe(-210);
    expect(report().rows[1]?.charges).toBe(30);
    expect(report().total.charges).toBe(-180);
  });
  it("totals outgoing cash withdrawals daily and monthly", () => {
    expect(report().rows[0]?.cash).toBe(-1000);
    expect(report().total.cash).toBe(-3000);
  });
  it("selected daily totals exclude extras outside the selected day", () => {
    expect(totalReport(report().rows.slice(1))).toMatchObject({ deposit: 5000, withdraw: -6000, profit: -1000, charges: 30, cash: -2000, floating: 0, creditCut: 0 });
  });
  it("ignores extras outside the loaded month and preserves zero days", () => {
    const r = monthlyReport([{ ...days[0], deposit: 0, withdraw: 0, fee: 0, pending: 0, withdrawn: 0 }], [{ day: "01/11/69", total: 900 }]);
    expect(r.rows).toHaveLength(1);
    expect(r.total).toMatchObject({ deposit: 0, withdraw: 0, profit: 0, charges: 0, cash: 0 });
  });
});
import { monthlyReport as mr, dayFeeCash } from "./monthly-report";
import { test as t2, expect as e2 } from "vitest";
t2("net = profit + charges + cash per day and month", () => {
  const r = mr([{ day: "171069", deposit: 1000, withdraw: 300, fee: 10, pending: -50, withdrawn: 100 }]);
  e2(r.rows[0]!.net).toBe(Math.round((r.rows[0]!.profit + r.rows[0]!.charges + r.rows[0]!.cash) * 100) / 100);
  e2(r.total.net).toBe(r.rows[0]!.net);
});
t2("dayFeeCash keeps only successful rows with a source account", () => {
  e2(dayFeeCash([
    { from: "A", fromType: "กดเงิน", out: "1,000", fee: "20", status: "สำเร็จ" },
    { from: "A", fromType: "ย้ายเงิน", out: "500", fee: "10", status: "รอตรวจ" },
    { from: "", out: "900", fee: "5", status: "สำเร็จ" },
  ])).toEqual({ fee: 20, cash: 1000 });
});
t2("home page net uses the same monthly definition from day inputs", () => {
  const { fee, cash } = dayFeeCash([{ from: "A", fromType: "กดเงิน", out: "100", fee: "10", status: "สำเร็จ" }]);
  const r = mr([{ day: "17/10/69", deposit: 5000, withdraw: 3000, fee, pending: -200, withdrawn: cash }], [{ day: "17/10/69", total: 50 }], [{ day: "17/10/69", total: 100 }]);
  e2(r.rows[0]!.net).toBe(Math.round((r.rows[0]!.profit + r.rows[0]!.charges + r.rows[0]!.cash) * 100) / 100);
  e2(r.rows[0]!.net).toBe(1640);
});
