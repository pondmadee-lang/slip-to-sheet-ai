import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { DepositWithdrawalSyncButton } from "./DepositWithdrawalSyncButton";
import { DEPOSIT_PENDING_MESSAGE, DEPOSIT_VERIFIED_MESSAGE } from "@/lib/withdrawal";

/** The component's own status region (the glass button kit adds a shared screen-reader announcer). */
const appStatus = () => screen.getAllByRole("status").find((el) => !el.hasAttribute("data-ui-sdk-announcer"))!;

const api = vi.hoisted(() => ({ start: vi.fn(), read: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/withdrawal.functions", () => ({ startWithdrawalSync: api.start, getWithdrawalSync: api.read }));
const running = { id: "a0f50b45-593b-43aa-b795-90952b83b233", day: "2024-02-29", kind: "both", status: "running" };
const withdrawal = { matchedAccounts: 2, changedAccounts: 1, totalAmount: 500, otherSheetAccountsNotInCcpay: 3, tabName: "29/02/67" };
const partial = {
  ...running,
  status: "partial",
  result: { kind: "both", tabName: "29/02/67", withdrawal, deposit: { status: "pending", message: DEPOSIT_PENDING_MESSAGE } },
};
const verified = {
  ...running,
  status: "partial",
  result: { kind: "both", tabName: "29/02/67", withdrawal, deposit: {
    status: "verified", message: DEPOSIT_VERIFIED_MESSAGE,
    matchedAccounts: 2, changedAccounts: 1, totalAmount: 1234.5, matchedAmount: 1200,
    normalTransactionCount: 7, unmatchedSourceAccounts: 1, otherSheetAccountsWithoutDeposits: 3,
    nameMismatchAccounts: 1, unmappedBankDirectoryAccounts: 0, floatingCount: 2,
    floatingAmount: 34.5, anomalousRows: 0, excludedBonusRows: 4, excludedOutsideDayRows: 2,
  } },
};
beforeEach(() => {
  vi.useFakeTimers(); api.start.mockReset(); api.read.mockReset();
  vi.spyOn(window, "confirm").mockReturnValue(true);
  api.start.mockResolvedValue(running); api.read.mockResolvedValue(running);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });
async function clickStart() {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "ซิงค์ฝาก-ถอน" })); });
}
it("confirms selected date/AE/AD, prevents duplicates, polls legacy success and refreshes", async () => {
  const done = vi.fn();
  api.read.mockResolvedValue({ ...running, kind: "withdraw", status: "success", result: withdrawal });
  render(<DepositWithdrawalSyncButton tab="29/02/67" onDone={done} />);
  await clickStart(); await clickStart();
  expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/29\/02\/67.*2024-02-29[\s\S]*AE[\s\S]*WingClub[\s\S]*ยังไม่เขียน AD/));
  expect(api.start).toHaveBeenCalledTimes(1);
  expect(api.start).toHaveBeenCalledWith({ data: { tab: "29/02/67" } });
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(appStatus().textContent).toContain("คงยอดเดิม 3 บัญชี");
  expect(done).toHaveBeenCalledTimes(1);
});
it("refreshes and unlocks after partial, showing withdrawal counts and the exact pending deposit warning", async () => {
  const done = vi.fn();
  api.read.mockResolvedValue(partial);
  render(<DepositWithdrawalSyncButton tab="29/02/67" onDone={done} />);
  await clickStart();
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  const status = appStatus();
  expect(status.textContent).toContain("ซิงค์ยอดถอนสำเร็จ แต่ตรวจสอบยอดฝากไม่สำเร็จ");
  expect(status.textContent).toContain("ตรงกัน 2 บัญชี · เปลี่ยนแปลง 1 บัญชี · รวม 500.00 ฿");
  expect(status.textContent).toContain(DEPOSIT_PENDING_MESSAGE);
  expect(status.textContent).toContain("อย่ากดซ้ำโดยไม่ตรวจ AE, AD และ runner ก่อน");
  expect(done).toHaveBeenCalledTimes(1);
  expect(screen.getByRole("button", { name: "ซิงค์ฝาก-ถอน" })).toBeEnabled();
});
it("shows verified WingClub deposit totals while making clear that AD was not written", async () => {
  api.read.mockResolvedValue(verified);
  render(<DepositWithdrawalSyncButton tab="29/02/67" onDone={vi.fn()} />);
  await clickStart();
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  const status = appStatus().textContent ?? "";
  expect(status).toContain("ตรวจสอบยอดฝากแล้ว แต่ยังไม่เขียน AD");
  expect(status).toContain("7 รายการ · ตรงชีต 2 บัญชี · ต่างจาก AD 1 บัญชี · รวม 1,234.50 ฿");
  expect(status).toContain("ยอดที่จับคู่ชีต 1,200.00 ฿");
  expect(status).toContain("ฝากลอย 2 รายการ / 34.50 ฿");
  expect(status).toContain(DEPOSIT_VERIFIED_MESSAGE);
});
it("does not submit a declined confirmation", async () => {
  vi.mocked(window.confirm).mockReturnValue(false);
  render(<DepositWithdrawalSyncButton tab="29/02/67" onDone={vi.fn()} />);
  await clickStart(); expect(api.start).not.toHaveBeenCalled();
});
it("keeps original job date when selected tab changes", async () => {
  const view = render(<DepositWithdrawalSyncButton tab="29/02/67" onDone={vi.fn()} />);
  await clickStart(); view.rerender(<DepositWithdrawalSyncButton tab="28/02/67" onDone={vi.fn()} />);
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(api.read).toHaveBeenCalledWith({ data: { tab: "29/02/67", id: running.id } });
});
it.each(["error", "network"])("retains safe failure without retry: %s", async (kind) => {
  const done = vi.fn();
  if (kind === "error") api.read.mockResolvedValue({ ...running, status: "error" });
  else api.read.mockRejectedValue(new Error("private"));
  render(<DepositWithdrawalSyncButton tab="29/02/67" onDone={done} />);
  await clickStart();
  await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
  expect(appStatus().textContent).toContain("ไม่ลองซ้ำอัตโนมัติ");
  expect(appStatus().textContent).not.toContain("private");
  expect(api.read).toHaveBeenCalledTimes(1); expect(done).not.toHaveBeenCalled();
  expect(screen.getByRole("button", { name: "ซิงค์ฝาก-ถอน" })).toBeDisabled();
});
it("bounds observation to ten minutes even if start never returns", async () => {
  api.start.mockReturnValue(new Promise(() => {}));
  render(<DepositWithdrawalSyncButton tab="29/02/67" onDone={vi.fn()} />);
  await clickStart();
  await act(async () => { await vi.advanceTimersByTimeAsync(600_000); });
  expect(appStatus().textContent).toContain("งานอาจยังทำงานอยู่");
  expect(api.start).toHaveBeenCalledTimes(1); expect(api.read).not.toHaveBeenCalled();
});
it("cancels observation, not the job, and cleans up on unmount", async () => {
  const view = render(<DepositWithdrawalSyncButton tab="29/02/67" onDone={vi.fn()} />);
  await clickStart(); fireEvent.click(screen.getByRole("button", { name: "หยุดติดตาม" }));
  await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
  expect(appStatus().textContent).toContain("ไม่ได้ยกเลิกงานที่ runner");
  expect(api.read).not.toHaveBeenCalled();
  view.unmount(); expect(vi.getTimerCount()).toBe(0);
});