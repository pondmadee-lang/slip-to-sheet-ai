import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

const { run, invalidateQueries } = vi.hoisted(() => ({ run: vi.fn(), invalidateQueries: vi.fn() }));
vi.mock("@/lib/admin.functions", () => ({ addNextDay: {} }));
vi.mock("@tanstack/react-start", async (importOriginal) => ({ ...await importOriginal(), useServerFn: () => run }));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ invalidateQueries }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }));

import { toast } from "sonner";
import { NextDayButton } from "./NextDayButton";

afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

it("does not create a page when the confirmation is declined", () => {
  vi.stubGlobal("confirm", vi.fn(() => false));
  render(<NextDayButton onOpen={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "เพิ่มหน้า" }));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("ไม่ปิดยอด"));
  expect(confirm).toHaveBeenCalledWith(expect.stringContaining("คอลัมน์ W"));
  expect(run).not.toHaveBeenCalled();
});

it("opens a newly created page and leaves the opening balance for a later carry", async () => {
  vi.stubGlobal("confirm", vi.fn(() => true));
  run.mockResolvedValue({ name: "17/11/69", created: true });
  const onOpen = vi.fn();
  render(<NextDayButton onOpen={onOpen} />);
  fireEvent.click(screen.getByRole("button", { name: "เพิ่มหน้า" }));
  await waitFor(() => expect(onOpen).toHaveBeenCalledWith("17/11/69"));
  expect(toast.success).toHaveBeenCalledWith("สร้างแท็บ 17/11/69 แล้ว · ยอดยกยังว่าง");
  expect(invalidateQueries).toHaveBeenCalledWith({ queryKey: ["dashboard"] });
  expect(screen.getByRole("button", { name: "เพิ่มหน้า" })).toBeEnabled();
});

it("opens an existing page when a second press does not create another tab", async () => {
  vi.stubGlobal("confirm", vi.fn(() => true));
  run.mockResolvedValue({ name: "16/11/69", created: false });
  const onOpen = vi.fn();
  render(<NextDayButton onOpen={onOpen} />);
  fireEvent.click(screen.getByRole("button", { name: "เพิ่มหน้า" }));
  await waitFor(() => expect(onOpen).toHaveBeenCalledWith("16/11/69"));
  expect(toast.info).toHaveBeenCalledWith("เปิดแท็บ 16/11/69 ที่มีอยู่แล้ว");
});
