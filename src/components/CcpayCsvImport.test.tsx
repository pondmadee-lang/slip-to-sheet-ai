import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TextDecoder, TextEncoder } from "node:util";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CcpayCsvImport } from "./CcpayCsvImport";

const api = vi.hoisted(() => ({ start: vi.fn(), read: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/withdrawal.functions", () => ({ startCcpayCsvImport: api.start, getWithdrawalSync: api.read }));

const tab = "23/11/69";
const csv = '"สรุปวัน","2026-11-23"\r\n';
const running = { id: "a0f50b45-593b-43aa-b795-90952b83b233", day: "2026-11-23", kind: "withdraw", status: "running" };
const result = { matchedAccounts: 28, changedAccounts: 27, totalAmount: 614101, otherSheetAccountsNotInCcpay: 93, tabName: tab };
const button = () => screen.getByRole("button", { name: "นำเข้ายอดถอน CCPay" });
let input: HTMLInputElement;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-24T00:00:00+07:00"));
  vi.stubGlobal("TextDecoder", TextDecoder);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  api.start.mockReset().mockResolvedValue(running);
  api.read.mockReset().mockResolvedValue({ ...running, status: "success", result });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

function setup() {
  const done = vi.fn();
  const { container } = render(<CcpayCsvImport tab={tab} onDone={done} />);
  input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  return done;
}
async function chooseFile(contents = csv) {
  const file = new File([contents], "ปิดรอบ.csv");
  Object.defineProperty(file, "arrayBuffer", { value: async () => new TextEncoder().encode(contents).buffer });
  await act(async () => { fireEvent.change(input, { target: { files: [file] } }); });
}

it("opens a file picker, confirms the selected tab and AE-only scope, and shows all 28 accounts", async () => {
  const done = setup();
  const open = vi.spyOn(input, "click");
  fireEvent.click(button());
  expect(open).toHaveBeenCalledOnce();
  expect(api.start).not.toHaveBeenCalled();
  await chooseFile();
  expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/23\/11\/69.*2026-11-23[\s\S]*28 บัญชี[\s\S]*AE เท่านั้น ไม่เปลี่ยน AD/));
  expect(api.start).toHaveBeenCalledExactlyOnceWith({ data: { tab, csv } });
  expect(button()).toBeDisabled();
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(api.read).toHaveBeenCalledExactlyOnceWith({ data: { tab, id: running.id } });
  expect(screen.getByRole("status")).toHaveTextContent("28 บัญชี · อัปเดต 27 บัญชี · ยอดถอนรวม 614,101.00 ฿");
  expect(done).toHaveBeenCalledOnce();
  expect(button()).toBeEnabled();
});

it("rejects a file for another day and skips an unconfirmed import", async () => {
  setup();
  await chooseFile(csv.replace("2026-11-23", "2026-11-22"));
  expect(screen.getByRole("status")).toHaveTextContent("วันที่ใน CSV ไม่ตรง");
  expect(window.confirm).not.toHaveBeenCalled();
  vi.mocked(window.confirm).mockReturnValue(false);
  await chooseFile();
  expect(api.start).not.toHaveBeenCalled();
  expect(button()).toBeEnabled();
});

it("unlocks after a definite CSV rejection, but not after an uncertain write result", async () => {
  setup();
  api.start.mockResolvedValueOnce({ status: "invalid-csv" });
  await chooseFile();
  expect(screen.getByRole("status")).toHaveTextContent("ยังไม่ได้เขียนชีต");
  expect(button()).toBeEnabled();
  await chooseFile();
  api.read.mockRejectedValueOnce(new Error("private"));
  await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
  expect(screen.getByRole("status")).toHaveTextContent("ไม่ลองซ้ำอัตโนมัติ");
  expect(screen.getByRole("status")).not.toHaveTextContent("private");
  expect(api.read).toHaveBeenCalledTimes(1);
  expect(button()).toBeDisabled();
});
it("shows why the runner did not start and allows an immediate retry", async () => {
  setup();
  api.start.mockResolvedValueOnce({ status: "not-started", reason: "tunnel ติดต่อ runner ไม่ได้ · ยังไม่ได้เขียนชีต" });
  await chooseFile();
  expect(screen.getByRole("status")).toHaveTextContent("tunnel ติดต่อ runner ไม่ได้ · ยังไม่ได้เขียนชีต");
  expect(button()).toBeEnabled();
  await chooseFile();
  expect(api.start).toHaveBeenCalledTimes(2);
});

it("locks after a runner job error until the sheet has been checked", async () => {
  setup();
  api.read.mockResolvedValueOnce({ ...running, status: "error" });
  await chooseFile();
  await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
  expect(screen.getByRole("status")).toHaveTextContent(".logs/latest.json");
  expect(button()).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "ตรวจแล้ว ปลดล็อกปุ่ม" }));
  expect(window.confirm).toHaveBeenLastCalledWith(expect.stringContaining("AE"));
  expect(button()).toBeEnabled();
});
