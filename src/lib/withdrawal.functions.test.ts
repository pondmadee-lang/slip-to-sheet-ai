import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ gate: vi.fn(), start: vi.fn(), read: vi.fn(), csv: vi.fn() }));
vi.mock("./gate.functions", () => ({ requireUnlocked: mocks.gate }));
vi.mock("./withdrawal.server", () => ({ startWithdrawal: mocks.start, readWithdrawal: mocks.read }));
vi.mock("./ccpay-import.server", () => ({ importCcpayCsv: mocks.csv }));
// Execute the attached middleware chain, rather than merely inspecting its source.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => {
    let middleware: Array<() => Promise<void>> = [];
    let validate: (input: unknown) => unknown = (input) => input;
    const builder = {
      middleware: (items: typeof middleware) => { middleware = items; return builder; },
      inputValidator: (fn: typeof validate) => { validate = fn; return builder; },
      handler: (fn: (args: { data: unknown }) => Promise<unknown>) => async (args: { data: unknown }) => {
        for (const gate of middleware) await gate();
        return fn({ data: validate(args.data) });
      },
    };
    return builder;
  },
}));
import { getWithdrawalSync, startCcpayCsvImport, startWithdrawalSync } from "./withdrawal.functions";

beforeEach(() => { vi.clearAllMocks(); mocks.gate.mockResolvedValue(undefined); });
it("rejects locked sessions for all endpoints before calling the proxy", async () => {
  mocks.gate.mockRejectedValue(new Error("locked"));
  await expect(startWithdrawalSync({ data: { tab: "29/02/67" } })).rejects.toThrow("locked");
  await expect(getWithdrawalSync({ data: { tab: "29/02/67", id: "a0f50b45-593b-43aa-b795-90952b83b233" } })).rejects.toThrow("locked");
  await expect(startCcpayCsvImport({ data: { tab: "29/02/67", csv: "file" } })).rejects.toThrow("locked");
  expect(mocks.gate).toHaveBeenCalledTimes(3);
  expect(mocks.csv).not.toHaveBeenCalled();
  expect(mocks.start).not.toHaveBeenCalled();
  expect(mocks.read).not.toHaveBeenCalled();
});
it("validates unlocked requests before invoking the proxy", async () => {
  await expect(startWithdrawalSync({ data: { tab: "290267" } })).rejects.toThrow();
  await expect(getWithdrawalSync({ data: { tab: "29/02/67", id: "../jobs" } })).rejects.toThrow();
  expect(mocks.start).not.toHaveBeenCalled(); expect(mocks.read).not.toHaveBeenCalled();
  await startWithdrawalSync({ data: { tab: "29/02/67" } });
  expect(mocks.start).toHaveBeenCalledWith({ tab: "29/02/67" });
});it("imports CCPay CSV directly for unlocked sessions", async () => {
  mocks.csv.mockResolvedValue({ status: "rejected", reason: "x" });
  await expect(startCcpayCsvImport({ data: { tab: "29/02/67", csv: "file" } })).resolves.toEqual({ status: "rejected", reason: "x" });
  expect(mocks.csv).toHaveBeenCalledWith({ tab: "29/02/67", csv: "file" });
});
