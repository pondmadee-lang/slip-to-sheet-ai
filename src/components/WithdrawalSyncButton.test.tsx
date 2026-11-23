import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WithdrawalSyncButton } from "./WithdrawalSyncButton";

const api = vi.hoisted(() => ({ start: vi.fn(), read: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/withdrawal.functions", () => ({ startWithdrawalSync: api.start, getWithdrawalSync: api.read }));
const running = { id: "a0f50b45-593b-43aa-b795-90952b83b233", day: "2024-02-29", status: "running" };
beforeEach(() => {
  vi.useFakeTimers(); api.start.mockReset(); api.read.mockReset();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  api.start.mockResolvedValue(running); api.read.mockResolvedValue(running);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });
async function clickStart() {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "ซิงค์รายการถอน" })); });
}
it("confirms selected date/AE, prevents duplicates, polls success and refreshes", async () => {
  const done = vi.fn();
  api.read.mockResolvedValue({ ...running, status: "success", result: { matchedAccounts: 2, changedAccounts: 1, totalAmount: 500, otherSheetAccountsNotInCcpay: 3, tabName: "29/02/67" } });
  render(<WithdrawalSyncButton tab="29/02/67" onDone={done} />);
  await clickStart(); await clickStart();
  expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/29\/02\/67.*2024-02-29[\s\S]*AE/));
  expect(api.start).toHaveBeenCalledTimes(1);
  expect(api.start).toHaveBeenCalledWith({ data: { tab: "29/02/67" } });
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(screen.getByRole("status").textContent).toContain("คงยอดเดิม 3 บัญชี");
  expect(done).toHaveBeenCalledTimes(1);
});
it("does not submit a declined confirmation", async () => {
  vi.mocked(window.confirm).mockReturnValue(false);
  render(<WithdrawalSyncButton tab="29/02/67" onDone={vi.fn()} />);
  await clickStart(); expect(api.start).not.toHaveBeenCalled();
});
it("keeps original job date when selected tab changes", async () => {
  const view = render(<WithdrawalSyncButton tab="29/02/67" onDone={vi.fn()} />);
  await clickStart(); view.rerender(<WithdrawalSyncButton tab="28/02/67" onDone={vi.fn()} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(api.read).toHaveBeenCalledWith({ data: { tab: "29/02/67", id: running.id } });
});
it.each(["error", "network"])("retains safe failure without retry: %s", async (kind) => {
  const done = vi.fn();
  if (kind === "error") api.read.mockResolvedValue({ ...running, status: "error" });
  else api.read.mockRejectedValue(new Error("private"));
  render(<WithdrawalSyncButton tab="29/02/67" onDone={done} />);
  await clickStart();
  await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
  expect(screen.getByRole("status").textContent).toContain("ไม่ลองซ้ำอัตโนมัติ");
  expect(screen.getByRole("status").textContent).not.toContain("private");
  expect(api.read).toHaveBeenCalledTimes(1); expect(done).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "ซิงค์รายการถอน" })).toBeDisabled();
});
it("bounds observation to ten minutes even if start never returns", async () => {
  api.start.mockReturnValue(new Promise(() => {}));
  render(<WithdrawalSyncButton tab="29/02/67" onDone={vi.fn()} />);
  await clickStart();
  await act(async () => { await vi.advanceTimersByTimeAsync(600_000); });
  expect(screen.getByRole("status").textContent).toContain("งานอาจยังทำงานอยู่");
  expect(api.start).toHaveBeenCalledTimes(1); expect(api.read).not.toHaveBeenCalled();
});
it("cancels observation, not the job, and cleans up on unmount", async () => {
  const view = render(<WithdrawalSyncButton tab="29/02/67" onDone={vi.fn()} />);
  await clickStart(); fireEvent.click(screen.getByRole("button", { name: "หยุดติดตาม" }));
  await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
  expect(screen.getByRole("status").textContent).toContain("ไม่ได้ยกเลิกงานที่ runner");
  expect(api.read).not.toHaveBeenCalled();
  view.unmount(); expect(vi.getTimerCount()).toBe(0);
});