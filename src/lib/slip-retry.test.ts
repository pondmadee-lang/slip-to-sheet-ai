import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
beforeEach(() => { vi.spyOn(Date, "now").mockReturnValue(Date.parse('2026-10-16T03:00:00Z')); });
afterEach(() => { vi.restoreAllMocks(); });
const mocks = vi.hoisted(() => ({ batchGet: vi.fn(), writeRow: vi.fn(), sheetsFetch: vi.fn(), listTabs: vi.fn(), ensureTab: vi.fn(), download: vi.fn(), readSlip: vi.fn() }));
vi.mock("./sheets.server", () => {
  let chain: Promise<unknown> = Promise.resolve();
  return { ...mocks, rng: (tab: string, range: string) => `${tab}!${range}`,
    serialize: (f: () => Promise<unknown>) => { const run = chain.then(f, f); chain = run.catch(() => {}); return run; },
    claimRow: async (o: any) => { await o.write(o.start); return o.start; } };
});
vi.mock("./telegram.server", () => ({ downloadAsDataUrl: mocks.download }));
vi.mock("./ai.server", () => ({ readSlip: mocks.readSlip }));
import { repostSlip, logSlip, retryUnreadSlips, loadState, save, claimSlipProcessing, releaseSlipProcessing, findMissing } from "./ledger.server";
describe("slip retry safety", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.listTabs.mockResolvedValue([{ title: "Slip Log" }]); mocks.sheetsFetch.mockResolvedValue({}); });
  it("rejects an existing reference without writing another ledger row", async () => {
    mocks.batchGet.mockResolvedValue([[['16/10/69', '10:00', '5', 'บันทึกไม่สำเร็จ', 'ABC', '100']], [['[KTB] REF:ABC']], []]);
    await expect(repostSlip('16/10/69', '5')).rejects.toThrow('เลขอ้างอิงซ้ำ');
    expect(mocks.writeRow).not.toHaveBeenCalled();
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it("shows receipts beyond row 5000 in the daily review", async () => {
    const rows: string[][] = Array.from({ length: 5220 }, () => []);
    rows[5218] = ['16/10/69', '10:00', 'late-message', 'บันทึก', 'LATE-REF', '100', '35', '', '', 'chat', 'file'];
    mocks.listTabs.mockResolvedValue([{ title: 'Slip Log' }, { title: '16/10/69' }]);
    mocks.batchGet.mockImplementation((ranges: string[]) => {
      const end = ranges[0]?.match(/K(\d+)$/)?.[1];
      return Promise.resolve([end ? rows.slice(0, Number(end) - 1) : rows, [['[KTB] REF:LATE-REF']]]);
    });
    const review = await findMissing('16/10/69');
    expect(review.received).toBe(1);
    expect(review.ok).toBe(1);
    expect(review.entries[0]?.msgId).toBe('late-message');
  });
  it("finds a late log entry and rejects its existing ledger reference before retrying", async () => {
    const rows: string[][] = Array.from({ length: 5220 }, () => []);
    rows[5218] = ['16/10/69', '10:00', 'late-message', 'บันทึก', 'LATE-REF', '100', '35', '', '', 'chat', 'file'];
    mocks.batchGet.mockImplementation((ranges: string[]) => {
      const end = ranges[0]?.match(/K(\d+)$/)?.[1];
      return Promise.resolve([end ? rows.slice(0, Number(end) - 1) : rows, [['[KTB] REF:LATE-REF']], []]);
    });
    await expect(repostSlip('16/10/69', 'late-message', undefined, undefined, 'chat')).rejects.toThrow('เลขอ้างอิงซ้ำ');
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
    mocks.batchGet.mockResolvedValue([[]]);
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

describe("retryUnreadSlips (auto backlog retry)", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.listTabs.mockResolvedValue([{ title: "Slip Log" }]); mocks.sheetsFetch.mockResolvedValue({}); });
  it("stops the batch when AI credits run out and does not write rows", async () => {
    const rows = [
      ['16/10/69', '10:00', '8', 'รอตรวจ', '', '', '6', 'อ่านไม่สำเร็จ: เครดิต AI หมด', '', 'chat', 'file1'],
      ['16/10/69', '10:01', '9', 'อ่านไม่สำเร็จ', '', '', '', 'download failed', '', 'chat', 'file2'],
    ];
    mocks.batchGet.mockImplementation((ranges: string[]) => Promise.resolve(ranges.length === 1 ? [rows] : [rows, [], []]));
    mocks.download.mockResolvedValue('img');
    mocks.readSlip.mockRejectedValue(new Error('เครดิต AI หมด กรุณาเติมเครดิตใน Settings → Plans & credits'));
    const out = await retryUnreadSlips();
    expect(mocks.readSlip).toHaveBeenCalledTimes(1);
    expect(out.stopped).toContain('เครดิต');
    expect(mocks.writeRow).not.toHaveBeenCalled();
  });
  it("ignores slips that are saved, not slips, or waiting for a human account pick", async () => {
    const rows = [
      ['16/10/69', '10:00', '1', 'จับคู่ไม่ได้', '', '', '', 'ต้องเลือกบัญชีต้นทาง', '', 'chat', 'file'],
      ['16/10/69', '10:01', '2', 'บันทึก', 'R1', '100', '5', '', '', 'chat', 'file'],
      ['16/10/69', '10:02', '3', 'รอตรวจ', '', '', '5', 'จับคู่ไม่ได้: บัญชีต้นทาง', '', 'chat', 'file'],
      ['16/10/69', '10:03', '4', 'ไม่ใช่สลิป', '', '', '', '', '', 'chat', 'file'],
    ];
    mocks.batchGet.mockResolvedValue([rows]);
    const out = await retryUnreadSlips();
    expect(out.tried).toBe(0);
    expect(mocks.download).not.toHaveBeenCalled();
  });
  it("retries an OCR-failed slip and writes exactly one row", async () => {
    mocks.batchGet.mockResolvedValue([[]]);
    const logRow = ['16/10/69', '10:00', '8', 'อ่านไม่สำเร็จ', '', '', '', 'download failed', '', 'chat', 'file'];
    mocks.batchGet.mockResolvedValueOnce([[logRow]]);
    mocks.batchGet.mockResolvedValueOnce([[logRow], [], []]);
    const account = ['Alice KTB 1234567890', 'KTB'];
    mocks.batchGet.mockResolvedValueOnce([[account], [], [], []]);
    mocks.listTabs.mockResolvedValue([{ title: 'Slip Log' }, { title: '16/10/69' }]);
    mocks.ensureTab.mockResolvedValue(false);
    mocks.download.mockResolvedValue('temporary-image');
    mocks.readSlip.mockResolvedValue({ is_slip: true, amount: 100, time: '10:00', from_account: '1234567890', from_bank: 'KTB', to_account: '1234567890', to_bank: 'KTB', reference: 'AUTO-REF' });
    mocks.writeRow.mockResolvedValue({});
    const out = await retryUnreadSlips();
    expect(out.saved).toBe(1);
    expect(mocks.writeRow).toHaveBeenCalledTimes(1);
    expect(mocks.writeRow.mock.calls[0]?.[2]).toEqual(['บอท', '10:00', '[KTB] REF:AUTO-REF', 'Alice KTB 1234567890', 'ย้ายเงิน', '', -100, 'Alice KTB 1234567890', 'รับเงิน', 100, '-', 'สำเร็จ']);
  });
  it("never re-reads a receipt still being processed by Telegram", async () => {
    mocks.batchGet.mockResolvedValue([[['16/10/69', '10:00', '8', 'รับรูป', '', '', '', '', '', 'chat', 'file']]]);
    expect(claimSlipProcessing('8', 'chat')).toBe(true);
    try { expect((await retryUnreadSlips()).tried).toBe(0); }
    finally { releaseSlipProcessing('8', 'chat'); }
    expect(mocks.download).not.toHaveBeenCalled();
    expect(mocks.readSlip).not.toHaveBeenCalled();
    expect(mocks.writeRow).not.toHaveBeenCalled();
  });
  it("rejects a direct retry while the Telegram handler is actually running", async () => {
    mocks.batchGet.mockResolvedValue([[['16/10/69', '10:00', '8', 'รับรูป', '', '', '', '', '', 'chat', 'file']], [], []]);
    expect(claimSlipProcessing('8', 'chat')).toBe(true);
    try { await expect(repostSlip('16/10/69', '8', undefined, undefined, 'chat')).rejects.toThrow('กำลัง'); }
    finally { releaseSlipProcessing('8', 'chat'); }
    expect(mocks.download).not.toHaveBeenCalled();
    expect(mocks.writeRow).not.toHaveBeenCalled();
  });
});

describe("REF check at the serialized write boundary", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listTabs.mockResolvedValue([{ title: '15/10/69' }, { title: '16/10/69' }]);
    mocks.ensureTab.mockResolvedValue(false);
  });
  it("writes only one row when original and retry saves share the same stale state and REF", async () => {
    const notes: string[][] = [];
    mocks.batchGet.mockImplementation((ranges: string[]) => Promise.resolve(ranges[0]?.endsWith('U2:AH534')
      ? [[['Alice KTB 1234567890', 'KTB']], [], [], []]
      : [notes, []]));
    mocks.writeRow.mockImplementation(async (_tab, _row, values) => { notes.push([String(values[2])]); });
    const state = await loadState('16/10/69', true);
    const input = { kind: 'transfer' as const, from: 'Alice KTB 1234567890', to: 'Alice KTB 1234567890', amount: 100, reference: 'RACE-REF', author: 'บอท' };
    const results = await Promise.allSettled([save(input, state), save(input, state)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
    expect(mocks.writeRow).toHaveBeenCalledTimes(1);
    expect(notes).toEqual([['REF:RACE-REF']]);
  });
  it("rejects a REF newly saved in the previous daily tab after state was loaded", async () => {
    mocks.batchGet.mockResolvedValueOnce([[['Alice KTB 1234567890', 'KTB']], [], [], []]);
    const state = await loadState('16/10/69', true);
    mocks.batchGet.mockResolvedValue([[], [['[KTB] REF:PREVIOUS-REF']]]);
    await expect(save({ kind: 'transfer', from: 'Alice KTB 1234567890', to: 'Alice KTB 1234567890', amount: 100, reference: 'PREVIOUS-REF', author: 'บอท' }, state)).rejects.toThrow('ซ้ำ');
    expect(mocks.batchGet).toHaveBeenLastCalledWith(['16/10/69!C2:C800', '15/10/69!C2:C800'], true);
    expect(mocks.writeRow).not.toHaveBeenCalled();
  });
});

describe("abandoned received receipts", () => {
  const account = 'Alice KTB 1234567890';
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listTabs.mockResolvedValue([{ title: 'Slip Log' }, { title: '16/10/69' }]);
    mocks.ensureTab.mockResolvedValue(false);
    mocks.sheetsFetch.mockResolvedValue({});
    mocks.download.mockResolvedValue('image');
    mocks.readSlip.mockResolvedValue({ is_slip: true, amount: 100, time: '08:30', from_account: '1234567890', from_bank: 'KTB', to_account: '1234567890', to_bank: 'KTB', reference: 'RECOVERED' });
    mocks.writeRow.mockResolvedValue({});
  });
  function received(tab: string, time: string, ref = '') {
    const row = [tab, time, '8', 'รับรูป', ref, '', '', '', '', 'chat', 'file'];
    mocks.batchGet.mockImplementation((ranges: string[]) => Promise.resolve(
      ranges[0]?.endsWith('U2:AH534') ? [[[account, 'KTB']], [], [], []] :
      ranges[0]?.startsWith('Slip Log!') ? [ [row], [], [] ] : [[], []]));
  }
  it('recovers a received receipt immediately at zero elapsed minutes, preserving OCR transfer time', async () => {
    received('16/10/69', '10:00');
    const out = await repostSlip('16/10/69', '8', undefined, undefined, 'chat');
    expect(out.status).toBe('สำเร็จ');
    expect(mocks.download).toHaveBeenCalledWith('file');
    expect(mocks.writeRow).toHaveBeenCalledTimes(1);
    expect(mocks.writeRow.mock.calls[0]?.[2]?.[1]).toBe('08:30');
  });
  it('auto-recovers a previous-day received receipt across Bangkok midnight', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-10-16T17:15:00Z'));
    received('16/10/69', '23:59');
    expect((await retryUnreadSlips()).saved).toBe(1);
    expect(mocks.writeRow).toHaveBeenCalledTimes(1);
  });
  it.each(['10:00', '10:01', '', '25:00'])('auto-recovers without imposing a waiting period from receipt time %s', async (time) => {
    received('16/10/69', time);
    expect((await retryUnreadSlips()).saved).toBe(1);
    expect(mocks.download).toHaveBeenCalledWith('file');
    expect(mocks.writeRow).toHaveBeenCalledTimes(1);
  });
  it('checks an already saved REF before downloading a received receipt', async () => {
    received('16/10/69', '09:00', 'RECOVERED');
    mocks.batchGet.mockResolvedValueOnce([[['16/10/69', '09:00', '8', 'รับรูป', 'RECOVERED', '', '', '', '', 'chat', 'file']], [['REF:RECOVERED']], []]);
    await expect(repostSlip('16/10/69', '8', undefined, undefined, 'chat')).rejects.toThrow('ซ้ำ');
    expect(mocks.download).not.toHaveBeenCalled();
    expect(mocks.writeRow).not.toHaveBeenCalled();
  });
  it('blocks retries while the original Telegram handler is running, even without a chat pick', async () => {
    received('16/10/69', '09:00');
    expect(claimSlipProcessing('8', 'chat')).toBe(true);
    try {
      await expect(repostSlip('16/10/69', '8')).rejects.toThrow('กำลังลงรายการ');
      expect((await retryUnreadSlips()).saved).toBe(0);
      expect(mocks.download).not.toHaveBeenCalled();
    } finally { releaseSlipProcessing('8', 'chat'); }
    expect((await repostSlip('16/10/69', '8', undefined, undefined, 'chat')).status).toBe('สำเร็จ');
  });
  it('does not auto-retry a received receipt without a Telegram file identifier', async () => {
    mocks.batchGet.mockResolvedValue([[['16/10/69', '09:00', '8', 'รับรูป', '', '', '', '', '', 'chat', '']]]);
    expect((await retryUnreadSlips()).tried).toBe(0);
    await expect(repostSlip('16/10/69', '8', undefined, undefined, 'chat')).rejects.toThrow('ไม่มีรหัสรูปเดิม');
    expect(mocks.writeRow).not.toHaveBeenCalled();
  });
});
