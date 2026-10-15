import { describe, it, expect } from "vitest";
import { summarizeMonth, addDepWd } from "./monthly";
describe("addDepWd", () => {
  it("sums deposits and withdrawals per account as positive", () => {
    const r = addDepWd(summarizeMonth([]), [
      { day: "14/10/69", name: "A", deposit: "1,000", withdraw: "" },
      { day: "15/10/69", name: "A", deposit: "500", withdraw: "-200" },
    ]);
    expect(r.accounts[0]).toMatchObject({ name: "A", deposit: 1500, withdraw: 200 });
    expect(r.types.deposit).toBe(1500);
    expect(r.days).toHaveLength(2);
  });
});
