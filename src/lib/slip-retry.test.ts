import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ batchGet: vi.fn(), writeRow: vi.fn(), sheetsFetch: vi.fn(), listTabs: vi.fn(), ensureTab: vi.fn(), download: vi.fn(), readSlip: vi.fn() }));
vi.mock("./sheets.server", () => ({ ...mocks, rng: (tab: string, range: string) => `${tab}!${range}`, serialize: (f: () => unknown) => f(), claimRow: async (o: any) => { await o.write(o.start); return o.start; } }));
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
  it("downloads a failed image again and writes one row from the new OCR result", async () => {
    mocks.batchGet.mockResolvedValueOnce([[['16/10/69', '10:00', '8', 'อ่านไม่สำเร็จ', '', '', '', 'download failed', '', 'chat', 'file']], [], []]);
    const account = ['Alice KTB 1234567890', 'KTB'];
    mocks.batchGet.mockResolvedValueOnce([[account], [], [], []]);
    mocks.listTabs.mockResolvedValue([{ title: 'Slip Log' }, { title: '16/10/69' }]);
    mocks.ensureTab.mockResolvedValue(false);
    mocks.download.mockResolvedValue('temporary-image');
    mocks.readSlip.mockResolvedValue({ is_slip: true, amount: 100, time: '10:00', from_account: '1234567890', from_bank: 'KTB', to_account: '1234567890', to_bank: 'KTB', reference: 'NEW-REF' });
    mocks.writeRow.mockResolvedValue({});
    const result = await repostSlip('16/10/69', '8', undefined, undefined, 'chat');
    expect(mocks.download).toHaveBeenCalledWith('file');
    expect(mocks.readSlip).toHaveBeenCalledWith('temporary-image');
    expect(mocks.writeRow).toHaveBeenCalledTimes(1);
    expect(mocks.writeRow.mock.calls[0]?.[2]).toEqual(['บอท', '10:00', '[KTB] REF:NEW-REF', 'Alice KTB 1234567890', 'ย้ายเงิน', '', -100, 'Alice KTB 1234567890', 'รับเงิน', 100, '-', 'สำเร็จ']);
    expect(result.row).toBe(2);
  });
});