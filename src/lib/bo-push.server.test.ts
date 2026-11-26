import { beforeEach, describe, expect, it, vi } from "vitest";
import { filterCrossDay, filterDeposits, filterFloating } from "./backoffice";
import { buildCapturedPayload, pageDepositDay, pushPayload } from "./bo-push";
import type { MasterAccount } from "./ledger";

const mocks = vi.hoisted(() => ({
  id: "1ZmPRwVJA_G_XgIYHXZkO86mWIrjcsTNc0v2nX60qAKI",
  listTabs: vi.fn(),
  batchGet: vi.fn(),
  sheetsFetch: vi.fn(),
  loadState: vi.fn(),
  writeFloating: vi.fn(),
  addCross: vi.fn(),
}));
vi.mock("./sheets.server", () => ({
  get SPREADSHEET_ID() {
    return mocks.id;
  },
  listTabs: mocks.listTabs,
  batchGet: mocks.batchGet,
  sheetsFetch: mocks.sheetsFetch,
  rng: (tab: string, range: string) => `${tab}!${range}`,
  serialize: async (fn: () => Promise<unknown>) => fn(),
}));
vi.mock("./ledger.server", () => ({
  loadState: mocks.loadState,
  writeFloatingImport: mocks.writeFloating,
  addCrossDayPending: mocks.addCross,
}));

const filters = { pageDepositDay, filterDeposits, filterFloating, filterCrossDay };
const acc = (name: string): MasterAccount => {
  const [, bank = "", number = ""] = name.split(" ");
  return {
    row: 2,
    name,
    bank,
    number,
    carry: 0,
    received: 0,
    cashIn: 0,
    moved: 0,
    withdrawn: 0,
    fee: 0,
    outstanding: 0,
    deposits: "",
    withdrawals: "",
    net: 0,
    status: "",
    group: "",
  };
};
const accounts = [
  acc("อัครพล BBL 0988423331"),
  acc("สุกัญญา KBANK 2211233640"),
  acc("วาสนา KTB 4970679193"),
];

function capture(
  kind: "deposit" | "withdraw",
  headers: string[],
  rows: string[][],
  dates: string[] = [],
) {
  return pushPayload.parse(
    buildCapturedPayload(
      kind,
      headers,
      rows,
      kind === "deposit" ? "รายการเติมเงิน" : "รายการถอน",
      dates,
      filters,
    ),
  );
}

describe("pushDirectImport", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.id = "1ZmPRwVJA_G_XgIYHXZkO86mWIrjcsTNc0v2nX60qAKI";
    mocks.listTabs.mockResolvedValue([
      { title: "16/10/69", sheetId: 1 },
      { title: "17/10/69", sheetId: 2 },
    ]);
    mocks.batchGet.mockResolvedValue([
      [["อัครพล BBL 0988423331"], ["สุกัญญา KBANK 2211233640"], ["วาสนา KTB 4970679193"]],
    ]);
    mocks.sheetsFetch.mockResolvedValue({});
    mocks.loadState.mockImplementation(async (tab: string) => ({
      today: tab,
      hasToday: true,
      accounts,
    }));
    mocks.writeFloating.mockResolvedValue({ replaced: true });
    mocks.addCross.mockResolvedValue({ added: 1, skipped: 0, missing: [], unresolved: [] });
  });

  it("writes a positive deposit into AD and does not touch column W", async () => {
    const { pushDirectImport } = await import("./bo-push.server");
    const payload = capture(
      "deposit",
      ["เวลาโอน", "เวลาเติม", "สถานะ", "รายละเอียด", "To", "ยอดเงิน"],
      [
        [
          "2026-10-16 12:00:00",
          "2026-10-16 12:05:00",
          "เติมเงินแล้ว",
          "",
          "to:kbank 2211233640/สุกัญญา",
          "150.5",
        ],
        [
          "2026-10-16 13:00:00",
          "2026-10-16 13:05:00",
          "เติมเงินแล้ว",
          "โบนัส",
          "to:kbank 2211233640/สุกัญญา",
          "40",
        ],
      ],
      ["2026-10-16"],
    );
    const result = await pushDirectImport("deposit", payload);
    expect(result.level).toBe("ok");
    expect(result.message).toContain("คอลัมน์ AD");
    expect(result.message).toContain("150.50");
    const body = JSON.parse(String(mocks.sheetsFetch.mock.calls[0]?.[1].body));
    expect(body.data).toEqual([{ range: "'16/10/69'!AD3", values: [[150.5]] }]);
    expect(JSON.stringify(body)).not.toContain("!W");
    expect(mocks.writeFloating).toHaveBeenCalledWith({ tab: "16/10/69", total: 0, count: 0 });
    expect(mocks.addCross).not.toHaveBeenCalled();
  });

  it("writes withdrawals as negatives in AE and replaces credit cut", async () => {
    const { pushDirectImport } = await import("./bo-push.server");
    const payload = capture(
      "withdraw",
      ["Datetime", "โอนจากธนาคาร", "ยอดถอน", "ยอดโอนได้"],
      [
        ["2026-10-16 10:00:00", "BBL/อัครพล กันธา ( 2 )/0988423331", "200", "200"],
        ["2026-10-16 11:00:00", "", "300", "0"],
      ],
    );
    const result = await pushDirectImport("withdraw", payload);
    expect(result.ok).toBe(true);
    const body = JSON.parse(String(mocks.sheetsFetch.mock.calls[0]?.[1].body));
    expect(body.data).toEqual([{ range: "'16/10/69'!AE2", values: [[-200]] }]);
    expect(mocks.writeFloating).toHaveBeenCalledWith({
      tab: "16/10/69",
      total: 300,
      count: 1,
      kind: "creditCut",
    });
  });

  it("reports unmatched accounts after saving the matched ones", async () => {
    const { pushDirectImport } = await import("./bo-push.server");
    const payload = capture(
      "withdraw",
      ["Datetime", "โอนจากธนาคาร", "ยอดโอนได้"],
      [
        ["2026-10-16 10:00:00", "BBL/อัครพล กันธา ( 2 )/0988423331", "200"],
        ["2026-10-16 11:00:00", "BBL/ใครไม่รู้/1111111111", "50"],
      ],
    );
    const result = await pushDirectImport("withdraw", payload);
    expect(result.level).toBe("partial");
    expect(result.message).toContain("1111111111");
    const body = JSON.parse(String(mocks.sheetsFetch.mock.calls[0]?.[1].body));
    expect(body.data).toEqual([{ range: "'16/10/69'!AE2", values: [[-200]] }]);
  });

  it("writes cross-day pending without an account total or column W", async () => {
    const { pushDirectImport } = await import("./bo-push.server");
    const payload = capture(
      "deposit",
      ["เวลาโอน", "เวลาเติม", "สถานะ", "ยอดเงิน", "To", "ref"],
      [["2026-10-17 13:18", "", "รอดำเนินการ", "600.11", "KTB/วาสนา/4970679193", "b-6621316"]],
      ["2026-10-17"],
    );
    const result = await pushDirectImport("deposit", payload);
    expect(result.level).toBe("partial");
    expect(result.ok).toBe(false);
    expect(result.message).toContain("ยังไม่ลงบัญชี");
    expect(mocks.sheetsFetch).not.toHaveBeenCalled();
    expect(mocks.addCross).toHaveBeenCalledWith(
      expect.objectContaining({
        tab: "17/10/69",
        author: "นำเข้าฝาก",
        items: [
          expect.objectContaining({
            amount: 600.11,
            name: "วาสนา KTB 4970679193",
            ref: "b-6621316",
          }),
        ],
      }),
    );
  });

  it("writes the matched withdrawal and leaves CC2PAY off every account", async () => {
    const { pushDirectImport } = await import("./bo-push.server");
    const sheet = [acc("อรุณ BBL 1111224378"), acc("พงศ์นรินทร์ KBANK 2241163760")];
    mocks.listTabs.mockResolvedValue([{ title: "25/11/69", sheetId: 9 }]);
    mocks.batchGet.mockResolvedValue([[["อรุณ BBL 1111224378"], ["พงศ์นรินทร์ KBANK 2241163760"]]]);
    mocks.loadState.mockResolvedValue({ today: "25/11/69", hasToday: true, accounts: sheet });
    const payload = capture(
      "withdraw",
      ["Datetime", "ยอดถอน", "โอนจากธนาคาร", "ยอดโอนได้", "สถานะ"],
      [
        ["2026-11-25 09:00:00", "500000", "cc2pay/CC2PAY Auto/9779304378", "1", "เรียบร้อย"],
        ["2026-11-25 18:00:00", "181690", "CC2PAY Auto/9779304378", "1", "เรียบร้อย"],
        ["2026-11-25 12:00:00", "500", "kbank/พงศ์นรินทร์ ...(5 )/2241163760", "480", "เรียบร้อย"],
        ["2026-11-24 12:00:00", "999", "kbank/พงศ์นรินทร์ ...(5 )/2241163760", "999", "เรียบร้อย"],
      ],
      ["2026-11-25 00:00", "2026-11-26 00:00"],
    );
    const result = await pushDirectImport("withdraw", payload);
    expect(result.level).toBe("ok");
    expect(result.message).toContain("คอลัมน์ AE");
    expect(result.message).toContain("CC2PAY");
    expect(result.message).toMatch(/681[,.]690/);
    const body = JSON.parse(String(mocks.sheetsFetch.mock.calls[0]?.[1].body));
    expect(body.data).toEqual([{ range: "'25/11/69'!AE3", values: [[-500]] }]);
    expect(JSON.stringify(body)).not.toContain("4378");
    expect(JSON.stringify(body)).not.toContain("9779304378");
  });

  it("refuses a missing day tab and the forbidden spreadsheet before writing", async () => {
    const { pushDirectImport } = await import("./bo-push.server");
    const payload = capture(
      "withdraw",
      ["Datetime", "โอนจากธนาคาร", "ยอดโอนได้"],
      [["2026-11-01 10:00:00", "BBL/อัครพล/0988423331", "20"]],
    );
    mocks.listTabs.mockResolvedValue([]);
    await expect(pushDirectImport("withdraw", payload)).rejects.toThrow("ยังไม่มีแท็บ");
    expect(mocks.sheetsFetch).not.toHaveBeenCalled();
    expect(mocks.loadState).not.toHaveBeenCalled();
    mocks.listTabs.mockClear();
    mocks.id = "1vkFysFAEvO9yx0plr0PFPZN6A0k6hs1iN3UU7_I7h5k";
    await expect(pushDirectImport("withdraw", payload)).rejects.toThrow("ไม่ได้รับอนุญาต");
    expect(mocks.listTabs).not.toHaveBeenCalled();
  });
});
