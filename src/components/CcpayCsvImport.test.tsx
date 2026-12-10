import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TextDecoder, TextEncoder } from "node:util";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CcpayCsvImport } from "./CcpayCsvImport";

const api = vi.hoisted(() => ({ start: vi.fn() }));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/withdrawal.functions", () => ({ startCcpayCsvImport: api.start }));

const tab = "23/11/69";
const csv = '"สรุปวัน","2026-11-23"\r\n';
const ok = { status: "success", tab, matchedAccounts: 28, changedAccounts: 27, totalAmount: 614101 };
const button = () => screen.getByRole("button", { name: "นำเข้ายอดถอน CCPay" });
let input: HTMLInputElement;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-11-24T00:00:00+07:00"));
  vi.stubGlobal("TextDecoder", TextDecoder);
  vi.spyOn(window, "confirm").mockReturnValue(true);
  api.start.mockReset().mockResolvedValue(ok);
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

it("opens a file picker, confirms the tab and AE-only scope, and shows the result", async () => {
  const done = setup();
  const open = vi.spyOn(input, "click");
  fireEvent.click(button());
  expect(open).toHaveBeenCalledOnce();
  await chooseFile();
  expect(window.confirm).toHaveBeenCalledWith(expect.stringMatching(/23\/11\/69.*2026-11-23[\s\S]*28 บัญชี[\s\S]*AE เท่านั้น ไม่เปลี่ยน AD/));
  expect(api.start).toHaveBeenCalledExactlyOnceWith({ data: { tab, csv } });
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
});

it("shows the server's rejection reason and stays usable after any failure", async () => {
  const done = setup();
  api.start.mockResolvedValueOnce({ status: "rejected", reason: "ชื่อไม่ตรงที่แถว 5 · ยังไม่ได้เขียนชีต" });
  await chooseFile();
  expect(screen.getByRole("status")).toHaveTextContent("ชื่อไม่ตรงที่แถว 5 · ยังไม่ได้เขียนชีต");
  api.start.mockRejectedValueOnce(new Error("private token"));
  await chooseFile();
  expect(screen.getByRole("status")).toHaveTextContent("เชื่อมต่อชีตไม่สำเร็จ");
  expect(screen.getByRole("status")).not.toHaveTextContent("private");
  expect(button()).toBeEnabled();
  expect(done).not.toHaveBeenCalled();
});
