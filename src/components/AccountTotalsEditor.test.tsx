import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ save: vi.fn(), invalidate: vi.fn(), error: vi.fn(), success: vi.fn() }));
vi.mock("@/lib/admin.functions", () => ({ updateAccountTotals: mocks.save }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries: mocks.invalidate }) }));
vi.mock("sonner", () => ({ toast: { error: mocks.error, success: mocks.success } }));
import { AccountTotalsEditor } from "./AccountTotalsEditor";
const props = { tab: "03/11/69", row: 7, name: "บัญชีทดสอบ", deposit: "1,000.00", withdraw: "-200.00" };
afterEach(cleanup);
beforeEach(() => vi.resetAllMocks());
it("saves the selected date and original snapshot even if a refresh changes displayed totals", async () => {
  mocks.save.mockResolvedValue({});
  const view = render(<AccountTotalsEditor {...props} />);
  fireEvent.click(screen.getByRole("button", { name: /แก้ไขฝาก/ }));
  expect(screen.getByRole("dialog")).toHaveTextContent("03/11/69");
  expect(screen.getByLabelText("ยอดถอน (บาท)")).toHaveValue(200);
  fireEvent.change(screen.getByLabelText("ยอดฝาก (บาท)"), { target: { value: "1250.25" } });
  view.rerender(<AccountTotalsEditor {...props} deposit="999.00" />);
  fireEvent.click(screen.getByText("บันทึก"));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(mocks.save).toHaveBeenCalledWith({ data: { tab: props.tab, row: 7, name: props.name, expectDeposit: "1,000.00", expectWithdraw: "-200.00", deposit: 1250.25, withdraw: 200 } });
});
it("cancel leaves the sheet untouched", () => {
  render(<AccountTotalsEditor {...props} />);
  fireEvent.click(screen.getByRole("button", { name: /แก้ไขฝาก/ })); fireEvent.click(screen.getByText("ยกเลิก"));
  expect(mocks.save).not.toHaveBeenCalled();
});
it("keeps edits open after a stale-data rejection", async () => {
  mocks.save.mockRejectedValue(new Error("ยอดเปลี่ยนแล้ว"));
  render(<AccountTotalsEditor {...props} />);
  fireEvent.click(screen.getByRole("button", { name: /แก้ไขฝาก/ })); fireEvent.click(screen.getByText("บันทึก"));
  await waitFor(() => expect(mocks.error).toHaveBeenCalledWith("ยอดเปลี่ยนแล้ว"));
  expect(screen.getByRole("dialog")).toBeInTheDocument();
});
