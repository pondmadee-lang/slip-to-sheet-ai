import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { DeactivateAccountButton } from "./DeactivateAccountButton";
afterEach(cleanup);
it("requires an explicit confirmation and cancel sends nothing", () => {
  const save = vi.fn(); render(<DeactivateAccountButton name="บัญชีตัวอย่าง SCB 0123456789" net={-12.34} onConfirm={save} />);
  fireEvent.click(screen.getByText("ปิดใช้งาน"));
  expect(screen.getByRole("alertdialog")).toHaveTextContent("ไม่ใช่การปิดบัญชีกับธนาคาร");
  expect(screen.getByRole("alertdialog")).toHaveTextContent("ตารางของวันนี้และต้นฉบับ");
  expect(screen.getByRole("alertdialog")).toHaveTextContent("-12.34");
  fireEvent.click(screen.getByText("ยกเลิก")); expect(save).not.toHaveBeenCalled();
});
it("prevents duplicate submissions and shows a recoverable error", async () => {
  let reject!: (e: Error) => void;
  const save = vi.fn(() => new Promise<void>((_, r) => { reject = r; }));
  render(<DeactivateAccountButton name="Fixture" net={0} onConfirm={save} />);
  fireEvent.click(screen.getByText("ปิดใช้งาน")); fireEvent.click(screen.getByText("ยืนยันปิดใช้งาน"));
  expect(screen.getByText("กำลังบันทึก…")).toBeDisabled(); expect(screen.getByText("ยกเลิก")).toBeDisabled();
  expect(save).toHaveBeenCalledTimes(1); reject(new Error("ยอดสุทธิเปลี่ยนแล้ว"));
  await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("ยอดสุทธิเปลี่ยนแล้ว"));
  expect(screen.getByText("ยืนยันปิดใช้งาน")).toBeEnabled();
});
it("closes the dialog only when the save succeeds", async () => {
  const save = vi.fn().mockResolvedValue(undefined); render(<DeactivateAccountButton name="Fixture" net={0} onConfirm={save} />);
  fireEvent.click(screen.getByText("ปิดใช้งาน")); fireEvent.click(screen.getByText("ยืนยันปิดใช้งาน"));
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()); expect(save).toHaveBeenCalledTimes(1);
});
