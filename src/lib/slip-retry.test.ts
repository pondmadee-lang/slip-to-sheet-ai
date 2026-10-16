import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ batchGet: vi.fn(), writeRow: vi.fn(), sheetsFetch: vi.fn(), listTabs: vi.fn(), ensureTab: vi.fn(), download: vi.fn(), readSlip: vi.fn() }));
vi.mock("./sheets.server", () => ({ ...mocks, rng: (tab: string, range: string) => `${tab}!${range}` }));
vi.mock("./telegram.server", () => ({ downloadAsDataUrl: mocks.download }));
vi.mock("./ai.server", () => ({ readSlip: mocks.readSlip }));
import { repostSlip, logSlip } from "./ledger.server";
describe("slip retry safety", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.listTabs.mockResolvedValue([{ title: "Slip Log" }]); mocks.sheetsFetch.mockResolvedValue({}); });
  it("rejects an existing reference without writing another ledger row", async () => {
    mocks.batchGet.mockResolvedValue([[['16/10/69', '10:00', '5', 'บันทึกไม่สำเร็จ', 'ABC', '100']], [['[KTB] REF:ABC']], []]);
    await expect(repostSlip('16/10/69', '5')).rejects.toThrow('เลขอ้างอิงซ้ำ');
    expect(mocks.writeRow).not.toHaveBeenCalled();
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it("rejects a second concurrent retry of the same chat and message", async () => {
    let release: ((value: string[][][]) => void) | undefined;
    mocks.batchGet.mockImplementationOnce(() => new Promise<string[][][]>((resolve) => { release = resolve; }));
    const first = repostSlip('16/10/69', '6', undefined, undefined, 'chat');
    await expect(repostSlip('16/10/69', '6', undefined, undefined, 'chat')).rejects.toThrow('กำลังลงรายการ');
    release?.([[], [], []]);
    await expect(first).rejects.toThrow('ไม่พบรายการ');
    expect(mocks.writeRow).not.toHaveBeenCalled();
  });
  it("stores only textual receipt identifiers in J and K", async () => {
    await logSlip({ tab: '16/10/69', time: '10:00', msgId: '7', result: 'รับรูป', ref: '', amount: '', row: '', note: 'ดาวน์โหลดรอดำเนินการ', chatId: 'chat', fileId: 'telegram-file' });
    const last = mocks.sheetsFetch.mock.calls.at(-1);
    const body = JSON.parse(last?.[1]?.body ?? '{}');
    expect(body.values[0]).toEqual(['16/10/69', '10:00', '7', 'รับรูป', '', '', '', 'ดาวน์โหลดรอดำเนินการ', '', 'chat', 'telegram-file']);
  });
});