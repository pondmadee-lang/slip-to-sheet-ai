import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ renameAccountSafely: vi.fn(), importAccountLimits: vi.fn() }));
vi.mock("./account-mutations.server", () => ({ renameAccountSafely: mocks.renameAccountSafely }));
vi.mock("./account-limits.server", () => ({ importAccountLimits: mocks.importAccountLimits }));
import { editAccount } from "./account-edit.server";

const input = { snapshot: JSON.stringify({ day: "12/11/69", source: "12/11/69", row: 2, values: ["Test BBL 0123456789", "BBL", ...Array(12).fill("")] }), oldName: "Test BBL 0123456789", person: "Test", bank: "BBL", number: "0123456789" };
describe("edit account daily limit", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.renameAccountSafely.mockResolvedValue({});
    mocks.importAccountLimits.mockResolvedValue({ imported: 1 });
  });
  it("writes baht as sheet units without changing daily account cells", async () => {
    await editAccount({ ...input, dailyLimit: 50000 });
    expect(mocks.renameAccountSafely).toHaveBeenCalled();
    expect(mocks.importAccountLimits).toHaveBeenCalledWith([
      { bank: "BBL", number: "0123456789", units: 5, displayName: "Test" },
    ]);
  });
  it("leaves the limit unchanged when the field is omitted", async () => {
    await editAccount(input);
    expect(mocks.importAccountLimits).not.toHaveBeenCalled();
  });
  it("attaches the edited limit to the new identity after renaming", async () => {
    await editAccount({ ...input, number: "0223456789", dailyLimit: 100000 });
    expect(mocks.renameAccountSafely).toHaveBeenCalledWith(
      input.oldName,
      expect.objectContaining({ number: "0223456789" }),
    );
    expect(mocks.importAccountLimits).toHaveBeenCalledWith([
      expect.objectContaining({ number: "0223456789", units: 10 }),
    ]);
    expect(mocks.renameAccountSafely.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.importAccountLimits.mock.invocationCallOrder[0]!,
    );
  });
  it.each([0, -1, Infinity, 1000000001])(
    "rejects invalid limit %s before any write",
    async (dailyLimit) => {
      await expect(editAccount({ ...input, dailyLimit })).rejects.toThrow();
      expect(mocks.renameAccountSafely).not.toHaveBeenCalled();
      expect(mocks.importAccountLimits).not.toHaveBeenCalled();
    },
  );
  it("requires a full account number for limit storage", async () => {
    await expect(editAccount({ ...input, number: "", dailyLimit: 10000 })).rejects.toThrow(
      "กรุณาระบุเลขบัญชี",
    );
    expect(mocks.renameAccountSafely).not.toHaveBeenCalled();
  });
  it("reports a partially saved account if the metadata write fails", async () => {
    mocks.importAccountLimits.mockRejectedValueOnce(new Error("Sheet unavailable"));
    await expect(editAccount({ ...input, person: "Updated", dailyLimit: 10000 })).rejects.toThrow(
      "แก้ข้อมูลบัญชีแล้ว แต่บันทึกวงเงินไม่สำเร็จ",
    );
  });
});

