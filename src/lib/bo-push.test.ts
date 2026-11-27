import { spawnSync } from "node:child_process";
import { describe, expect, it, vi } from "vitest";
import { filterCrossDay, filterDeposits, filterFloating, importDay } from "./backoffice";
import {
  buildCapturedPayload,
  describeDirectImport,
  directBookmarklet,
  directPageProblem,
  pageDepositDay,
  planDirectImport,
  pushFieldError,
  pushInput,
  pushPayload,
  readWingClub,
  tabForIso,
  type DirectPlan,
} from "./bo-push";
import { boPushNext, isBoPushReturn, unlockSearch, WINGCLUB_ORIGIN } from "./bo-push-route";
import type { MasterAccount } from "./ledger";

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
const depositHeaders = ["เวลาโอน", "เวลาเติม", "สถานะ", "รายละเอียด", "To", "ยอดเงิน"];
const depositRows = [
  [
    "2026-10-16 12:00:00",
    "2026-10-16 12:05:00",
    "เติมเงินแล้ว",
    "",
    "to:kbank 2211233640/สุกัญญา",
    "100.50",
  ],
  [
    "2026-10-16 13:00:00",
    "2026-10-16 13:05:00",
    "เติมเงินแล้ว",
    "",
    "to:kbank 2211233640/สุกัญญา",
    "50",
  ],
  [
    "2026-10-16 14:00:00",
    "2026-10-16 14:05:00",
    "เติมเงินแล้ว",
    "bonus-com",
    "to:kbank 2211233640/สุกัญญา",
    "40",
  ],
  [
    "2026-10-16 15:00:00",
    "2026-10-16 15:05:00",
    "รอดำเนินการ",
    "",
    "to:kbank 2211233640/สุกัญญา",
    "70",
  ],
  [
    "2026-10-16 16:00:00",
    "2026-10-16 16:05:00",
    "เติมเงินแล้ว",
    "",
    "to:bbl 1111111111/ใครไม่รู้",
    "9",
  ],
];

function depositPayload(now = Date.now()) {
  vi.spyOn(Date, "now").mockReturnValue(now);
  try {
    return pushPayload.parse(
      buildCapturedPayload(
        "deposit",
        depositHeaders,
        depositRows,
        "รายการเติมเงิน",
        ["2026-10-16"],
        filters,
      ),
    );
  } finally {
    vi.restoreAllMocks();
  }
}

describe("day tab of the transactions", () => {
  it("round-trips a Buddhist daily tab", () => {
    expect(tabForIso("2026-10-16")).toBe("16/10/69");
    expect(importDay("16/10/69")).toBe("2026-10-16");
    expect(tabForIso("2026-02-31")).toBe("");
  });
  it("uses the from-date of a datetime range and ignores cross-midnight fills", () => {
    expect(pageDepositDay(["2026-10-16", "2026-10-16"], depositHeaders, depositRows)).toBe(
      "2026-10-16",
    );
    expect(
      pageDepositDay(["2026-11-25 00:00", "2026-11-26 00:00"], depositHeaders, depositRows),
    ).toBe("2026-11-25");
    expect(pageDepositDay([], depositHeaders, [depositRows[0]!])).toBe("2026-10-16");
    const crossed = depositRows.map((row, index) =>
      index ? row : row.map((cell, column) => (column === 1 ? "2026-10-17 00:10:00" : cell)),
    );
    expect(pageDepositDay(["2026-10-16 00:00", "2026-10-17 00:00"], depositHeaders, crossed)).toBe(
      "2026-10-16",
    );
    expect(pageDepositDay([], depositHeaders, crossed)).toBe("2026-10-16");
    expect(pageDepositDay(["2026-10-16", "2026-10-17"], depositHeaders, depositRows)).toBe(
      "2026-10-16",
    );
    const mixed = [
      depositRows[0]!,
      depositRows[0]!.map((cell, column) => (column === 0 ? "2026-10-17 01:00:00" : cell)),
    ];
    expect(pageDepositDay([], depositHeaders, mixed)).toBe("");
  });
  it("identifies the WingClub page from table headers", () => {
    expect(directPageProblem("deposit", WINGCLUB_ORIGIN, ["เวลาเติม", "To", "ยอดเงิน"])).toBeNull();
    expect(
      directPageProblem(
        "deposit",
        WINGCLUB_ORIGIN,
        ["เวลาเติม", "To", "ยอดเงิน"],
        "รายการเติมเงิน",
      ),
    ).toBeNull();
    expect(
      directPageProblem("withdraw", WINGCLUB_ORIGIN, ["Datetime", "ยอดถอน", "โอนจากธนาคาร"]),
    ).toBeNull();
    expect(directPageProblem("deposit", WINGCLUB_ORIGIN, [], "รายการเติมเงิน")).toBeNull();
    expect(directPageProblem("withdraw", WINGCLUB_ORIGIN, ["ชื่อ"], "รายการถอน")).toBeNull();
    expect(
      directPageProblem("deposit", "https://evil.example", ["เวลาเติม", "To", "ยอดเงิน"]),
    ).toMatch(/WingClub/);
    expect(
      directPageProblem("deposit", WINGCLUB_ORIGIN, ["Datetime", "ยอดถอน", "โอนจากธนาคาร"]),
    ).toMatch(/รายการเติมเงิน/);
    expect(
      directPageProblem(
        "deposit",
        WINGCLUB_ORIGIN,
        ["Datetime", "ยอดถอน", "โอนจากธนาคาร"],
        "รายการเติมเงิน",
      ),
    ).toMatch(/รายการเติมเงิน/);
    expect(directPageProblem("withdraw", WINGCLUB_ORIGIN, ["เวลาเติม", "To", "ยอดเงิน"])).toMatch(
      /รายการถอน/,
    );
    expect(directPageProblem("deposit", WINGCLUB_ORIGIN, ["แดชบอร์ด"])).toMatch(/รายการเติมเงิน/);
    expect(directPageProblem.toString()).toContain(WINGCLUB_ORIGIN);
  });
});

describe("direct capture and plan", () => {
  it("keeps the deposit filter, positive matched totals and unmatched accounts", () => {
    const now = 1_700_000_000_000;
    const payload = depositPayload(now);
    expect(payload.depositFilter).toMatchObject({ day: "2026-10-16", included: 3, excluded: 2 });
    expect(payload.rows).toEqual([
      ["to:kbank 2211233640/สุกัญญา", "150.5", "2"],
      ["to:bbl 1111111111/ใครไม่รู้", "9", "1"],
    ]);
    const plan = planDirectImport("deposit", payload, accounts, now + 1_000);
    expect(plan.tab).toBe("16/10/69");
    expect(plan.totals).toEqual([{ name: "สุกัญญา KBANK 2211233640", amount: 150.5 }]);
    expect(plan.unmatched).toEqual([{ cell: "to:bbl 1111111111/ใครไม่รู้", amount: 9 }]);
    expect(plan.transactions).toBe(2);
    expect(() => planDirectImport("withdraw", payload, accounts, now + 1_000)).toThrow(
      "ไม่ใช่ยอดถอน",
    );
    expect(() => planDirectImport("deposit", payload, accounts, now + 11 * 60_000)).toThrow(
      "หมดอายุ",
    );
  });
  it("sums withdrawals for one day and leaves amounts positive for the AE writer", () => {
    const now = 1_700_000_000_000;
    vi.spyOn(Date, "now").mockReturnValue(now);
    const payload = pushPayload.parse(
      buildCapturedPayload(
        "withdraw",
        ["Datetime", "โอนจากธนาคาร", "ยอดถอน", "ยอดโอนได้"],
        [
          ["2026-10-16 10:00:00", "BBL/อัครพล กันธา ( 2 )/0988423331", "200", "200"],
          ["2026-10-16 11:00:00", "", "300.25", "0"],
        ],
        "รายการถอน",
        [],
        filters,
      ),
    );
    vi.restoreAllMocks();
    const plan = planDirectImport("withdraw", payload, accounts, now);
    expect(plan).toMatchObject({
      tab: "16/10/69",
      totals: [{ name: "อัครพล BBL 0988423331", amount: 200 }],
      creditCut: { total: 300.25, count: 1 },
    });
    expect(plan.totals.every((row) => row.amount > 0)).toBe(true);
  });
  it("keeps an unfinished transfer on its transfer day without an account total", () => {
    const now = Date.now();
    const payload = pushPayload.parse(
      buildCapturedPayload(
        "deposit",
        ["เวลาโอน", "เวลาเติม", "สถานะ", "ยอดเงิน", "To", "ref"],
        [["2026-10-17 13:18", "", "รอดำเนินการ", "600.11", "KTB/วาสนา/4970679193", "b-6621316"]],
        "รายการเติมเงิน",
        ["2026-10-17"],
        filters,
      ),
    );
    const plan = planDirectImport("deposit", payload, accounts, now);
    expect(plan.totals).toEqual([]);
    expect(plan.crossDay).toEqual([
      expect.objectContaining({
        xferDay: "2026-10-17",
        amount: 600.11,
        name: "วาสนา KTB 4970679193",
        ref: "b-6621316",
      }),
    ]);
  });
});

describe("return path", () => {
  const next = "/bo-push?kind=deposit&nonce=abc123xyz789";
  it("accepts only the popup path", () => {
    expect(isBoPushReturn(next)).toBe(true);
    expect(boPushNext("/bo-push", "?kind=withdraw&nonce=abc123xyz789")).toBe(
      "/bo-push?kind=withdraw&nonce=abc123xyz789",
    );
    expect(boPushNext("/", "?kind=deposit&nonce=abc123xyz789")).toBeUndefined();
    expect(isBoPushReturn("https://evil.example/bo-push?kind=deposit&nonce=abc123xyz789")).toBe(
      false,
    );
    expect(
      isBoPushReturn("/bo-push?kind=deposit&nonce=abc123xyz789&next=https://evil.example"),
    ).toBe(false);
    expect(isBoPushReturn("//evil.example")).toBe(false);
    expect(unlockSearch({ next: "https://evil.example" })).toEqual({ next: undefined });
    expect(unlockSearch({ next })).toEqual({ next });
  });
});

describe("result text", () => {
  const plan: DirectPlan = {
    kind: "withdraw",
    day: "2026-10-16",
    tab: "16/10/69",
    totals: [{ name: "อัครพล BBL 0988423331", amount: 200 }],
    transactions: 1,
    total: 200,
    unmatched: [{ cell: "BBL/ใครไม่รู้/111", amount: 50 }],
    excluded: 0,
    columnsOk: true,
    creditCut: { total: 10, count: 1 },
    crossDay: [],
  };
  it("says which accounts were saved and which were not", () => {
    const result = describeDirectImport(plan, {
      written: 1,
      col: "AE",
      missingNames: [],
      credit: { replaced: true },
    });
    expect(result.level).toBe("partial");
    expect(result.message).toContain("แท็บ 16/10/69");
    expect(result.message).toContain("คอลัมน์ AE");
    expect(result.message).toContain("200.00");
    expect(result.message).toContain("จับคู่บัญชีไม่ได้");
    expect(result.message).toContain("ตัดเครดิต");
  });
});

function installPage(
  title: string,
  headers: string[],
  rows: string[][],
  dates: string[] = [],
  active = "",
) {
  document.title = title;
  document.body.replaceChildren();
  const table = document.createElement("table");
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const header of headers) {
    const cell = document.createElement("th");
    cell.textContent = header;
    headRow.appendChild(cell);
  }
  head.appendChild(headRow);
  const body = document.createElement("tbody");
  for (const row of rows) {
    const tr = document.createElement("tr");
    for (const value of row) {
      const cell = document.createElement("td");
      cell.textContent = value;
      tr.appendChild(cell);
    }
    body.appendChild(tr);
  }
  table.append(head, body);
  document.body.appendChild(table);
  for (const date of dates) {
    const input = document.createElement("input");
    input.type = /[ T]\d{2}:\d{2}/.test(date) ? "text" : "date";
    input.value = date;
    document.body.appendChild(input);
  }
  if (active) {
    const button = document.createElement("button");
    button.textContent = active;
    button.className = "btn";
    document.body.appendChild(button);
  }
}

function runBookmarklet(
  kind: "deposit" | "withdraw",
  origin = "https://ledger.example",
  prompt: (message?: string, value?: string) => string | null = () => null,
  jQuery?: unknown,
) {
  const popup = { postMessage: vi.fn(), focus: vi.fn(), closed: false };
  const listeners: ((event: { origin: string; source: unknown; data: unknown }) => void)[] = [];
  const timers: { kind: "timeout" | "interval"; fn: () => void }[] = [];
  const fakeWindow = {
    location: { origin: WINGCLUB_ORIGIN },
    __ttBoDirect: 0,
    open: vi.fn(() => popup),
    addEventListener: (
      _type: string,
      fn: (event: { origin: string; source: unknown; data: unknown }) => void,
    ) => {
      listeners.push(fn);
    },
    removeEventListener: () => {},
    setTimeout: (fn: () => void) => {
      timers.push({ kind: "timeout", fn });
      return 1;
    },
    clearTimeout: () => {},
    setInterval: (fn: () => void) => {
      timers.push({ kind: "interval", fn });
      return 2;
    },
    clearInterval: () => {},
    prompt,
    jQuery,
  };
  const code = directBookmarklet(kind, origin).replace(/^javascript:/, "");
  new Function("document", "window", code)(document, fakeWindow);
  return { popup, listeners, fakeWindow, timers };
}

describe("bookmarklet", () => {
  it("sends the deposit page to the signed-in origin and shows the reply", () => {
    installPage("รายการเติมเงิน", depositHeaders, depositRows, ["2026-10-16"]);
    const { popup, listeners, fakeWindow } = runBookmarklet("deposit");
    const url = String((fakeWindow.open.mock.calls as unknown as unknown[][])[0]?.[0]);
    expect(url.startsWith("https://ledger.example/bo-push?kind=deposit&nonce=")).toBe(true);
    expect(directBookmarklet("deposit", "https://ledger.example")).not.toContain("APP_PASSWORD");
    expect(directBookmarklet("deposit", "https://ledger.example")).not.toContain(
      "1vkFysFAEvO9yx0plr0PFPZN6A0k6hs1iN3UU7_I7h5k",
    );
    const nonce = new URL(url).searchParams.get("nonce");
    listeners[0]?.({
      origin: "https://evil.example",
      source: popup,
      data: { v: 1, type: "bo-ready", nonce },
    });
    expect(popup.postMessage).not.toHaveBeenCalled();
    listeners[0]?.({
      origin: "https://ledger.example",
      source: popup,
      data: { v: 1, type: "bo-ready", nonce },
    });
    const message = popup.postMessage.mock.calls[0]?.[0];
    expect(popup.postMessage.mock.calls[0]?.[1]).toBe("https://ledger.example");
    expect(message.payload.rows[0][1]).toBe("150.5");
    listeners[0]?.({
      origin: "https://ledger.example",
      source: popup,
      data: {
        v: 1,
        type: "bo-result",
        nonce,
        level: "ok",
        message: "บันทึกฝากแล้ว\nแท็บ 16/10/69 · 2 บัญชี",
      },
    });
    expect(document.getElementById("tt-bo-direct")?.textContent).toContain("บันทึกแล้ว");
    expect(document.getElementById("tt-bo-direct")?.textContent).toContain("แท็บ 16/10/69");
  });
  it("stops on the wrong page and another site, and keeps one day of a withdrawal table", () => {
    installPage("Matching WingClub", ["ชื่อ", "ยอด"], [["a", "1"]]);
    const wrong = runBookmarklet("deposit");
    expect(wrong.fakeWindow.open).not.toHaveBeenCalled();
    expect(document.getElementById("tt-bo-direct")?.textContent).toContain("รายการเติมเงิน");
    installPage("รายการเติมเงิน", depositHeaders, depositRows, ["2026-10-16"]);
    const other = {
      location: { origin: "https://evil.example" },
      __ttBoDirect: 0,
      open: vi.fn(),
      addEventListener: () => {},
      removeEventListener: () => {},
      setTimeout: () => 1,
      clearTimeout: () => {},
      setInterval: () => 2,
      clearInterval: () => {},
    };
    new Function(
      "document",
      "window",
      directBookmarklet("deposit", "https://ledger.example").replace(/^javascript:/, ""),
    )(document, other);
    expect(other.open).not.toHaveBeenCalled();
    expect(document.getElementById("tt-bo-direct")?.textContent).toContain("WingClub");
    installPage(
      "Matching WingClub",
      ["Datetime", "โอนจากธนาคาร", "ยอดถอน", "ยอดโอนได้", "สถานะ"],
      [
        ["2026-10-16 10:00:00", "BBL/อัครพล/0988423331", "10", "99", "เรียบร้อย"],
        ["2026-10-17 10:00:00", "BBL/อัครพล/0988423331", "10", "99", "เรียบร้อย"],
      ],
      ["2026-10-16 00:00", "2026-10-17 00:00"],
    );
    const many = runBookmarklet("withdraw");
    expect(many.fakeWindow.open).toHaveBeenCalled();
    const message = many.popup.postMessage;
    many.listeners[0]?.({
      origin: "https://ledger.example",
      source: many.popup,
      data: {
        v: 1,
        type: "bo-ready",
        nonce: new URL(
          String((many.fakeWindow.open.mock.calls as unknown as unknown[][])[0]?.[0]),
        ).searchParams.get("nonce"),
      },
    });
    expect(message.mock.calls[0]?.[0].payload.rows).toEqual([["BBL/อัครพล/0988423331", "10", "1"]]);
    expect(message.mock.calls[0]?.[0].payload.withdrawalDay).toBe("2026-10-16");
  });
  it("resets the click guard when the popup closes or the wait times out", () => {
    installPage("รายการเติมเงิน", depositHeaders, depositRows, ["2026-10-16"]);
    const timed = runBookmarklet("deposit");
    expect(timed.fakeWindow.__ttBoDirect).toBe(1);
    timed.timers.find((timer) => timer.kind === "timeout")?.fn();
    expect(timed.fakeWindow.__ttBoDirect).toBe(0);
    expect(document.getElementById("tt-bo-direct")?.textContent).toContain("ยังไม่ได้เข้าสู่ระบบ");
    const closed = runBookmarklet("deposit");
    closed.popup.closed = true;
    closed.timers.find((timer) => timer.kind === "interval")?.fn();
    expect(closed.fakeWindow.__ttBoDirect).toBe(0);
    expect(document.getElementById("tt-bo-direct")?.textContent).toContain("ถูกปิด");
  });
});

describe("minified bookmarklet", () => {
  it("still reads the deposit table after identifier renaming", () => {
    const built = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
      import * as esbuild from "esbuild";
      import path from "node:path";
      const result = await esbuild.build({
        stdin: { contents: "export { directBookmarklet } from \\"./bo-push.ts\\";", resolveDir: path.resolve("src/lib"), sourcefile: "bo-entry.ts", loader: "ts" },
        bundle: true, minify: true, format: "iife", globalName: "Bo", write: false, platform: "browser",
      });
      process.stdout.write(new Function(result.outputFiles[0].text + "; return Bo.directBookmarklet('withdraw', 'https://ledger.example');")());
    `,
      ],
      { encoding: "utf8" },
    );
    if (built.status !== 0) throw new Error(built.stderr);
    const code = built.stdout;
    expect(code.startsWith("javascript:")).toBe(true);
    expect(code).not.toMatch(/[\n\r]/);
    installPage(
      "Matching WingClub",
      ["Datetime", "โอนจากธนาคาร", "ยอดถอน", "ยอดโอนได้", "สถานะ"],
      [
        ["2026-10-16 10:00:00", "BBL/อัครพล กันธา ( 2 )/0988423331", "200", "999", "เรียบร้อย"],
        ["2026-10-16 11:00:00", "cc2pay/CC2PAY Auto/9779304378", "681690", "1", "เรียบร้อย"],
      ],
    );
    const popup = { postMessage: vi.fn(), focus: () => {}, closed: false };
    const listeners: ((event: { origin: string; source: unknown; data: unknown }) => void)[] = [];
    const fakeWindow = {
      location: { origin: WINGCLUB_ORIGIN },
      __ttBoDirect: 0,
      open: vi.fn(() => popup),
      focus: () => {},
      addEventListener: (
        _type: string,
        fn: (event: { origin: string; source: unknown; data: unknown }) => void,
      ) => listeners.push(fn),
      removeEventListener: () => {},
      setTimeout: () => 1,
      clearTimeout: () => {},
      setInterval: () => 2,
      clearInterval: () => {},
      prompt: () => null,
    };
    new Function("document", "window", code.replace(/^javascript:/, ""))(document, fakeWindow);
    const nonce = new URL(
      String((fakeWindow.open.mock.calls as unknown as unknown[][])[0]?.[0]),
    ).searchParams.get("nonce");
    listeners[0]?.({
      origin: "https://ledger.example",
      source: popup,
      data: { v: 1, type: "bo-ready", nonce },
    });
    expect(popup.postMessage.mock.calls[0]?.[0].payload.creditCut).toEqual({ total: 0, count: 0 });
    expect(popup.postMessage.mock.calls[0]?.[0].payload.rows).toEqual([
      ["BBL/อัครพล กันธา ( 2 )/0988423331", "200", "1"],
    ]);
    expect(popup.postMessage.mock.calls[0]?.[0].payload.ccpaySkipped).toEqual({
      total: 681690,
      count: 1,
    });
    expect(popup.postMessage.mock.calls[0]?.[0].payload.headers[1]).toBe("ยอดถอน");
  });
});

const wingDepositHeaders = [
  "ID",
  "Refer",
  "เวลาโอน",
  "Username",
  "ชื่อ-นามสกุล",
  "รายละเอียด",
  "To",
  "ยอดเงิน",
  "Credit",
  "เวลาเติม",
  "สถานะ",
  "แอดมิน",
];
const wingWithdrawHeaders = [
  "Datetime",
  "Username",
  "ชื่อ-นามสกุล",
  "ฝากล่าสุด",
  "ยอดถอน",
  "โปร",
  "เทิน",
  "ทำยอด",
  "ถอนสูงสุด",
  "Credit",
  "โอนจากธนาคาร",
  "ยอดโอนได้",
  "เวลาโอน",
  "สถานะ",
  "แอดมิน",
];

describe("WingClub page fixture", () => {
  const depositRows = [
    [
      "1",
      "r1",
      "2026-11-25 10:00:00",
      "u1",
      "พันธ์ทิพย์",
      "",
      "to:ktb 5200703158/พันธ์ทิพย์ ศูนย์อย(20)",
      "1000",
      "1000",
      "2026-11-25 10:02:00",
      "เติมเงินแล้ว",
      "a",
    ],
    [
      "2",
      "r2",
      "0000-00-00 00:00:00",
      "u2",
      "โบนัส",
      "bonus-com",
      "",
      "50",
      "50",
      "2026-11-25 11:00:00",
      "เติมเงินแล้ว",
      "a",
    ],
    [
      "3",
      "r3",
      "2026-11-25 23:50:00",
      "u3",
      "สุกัญญา",
      "",
      "to:kbank 2211233640/สุกัญญา",
      "80",
      "80",
      "2026-11-26 00:10:00",
      "เติมเงินแล้ว",
      "a",
    ],
    [
      "4",
      "r4",
      "2026-11-25 12:00:00",
      "u4",
      "สุกัญญา",
      "",
      "to:kbank 2211233640/สุกัญญา",
      "70",
      "70",
      "",
      "รอดำเนินการ",
      "a",
    ],
    [
      "5",
      "r5",
      "2026-11-26 01:00:00",
      "u5",
      "สุกัญญา",
      "",
      "to:kbank 2211233640/สุกัญญา",
      "30",
      "30",
      "2026-11-26 01:02:00",
      "เติมเงินแล้ว",
      "a",
    ],
    [
      "6",
      "r6",
      "0000-00-00 00:00:00",
      "u6",
      "สุกัญญา",
      "",
      "to:kbank 2211233640/สุกัญญา",
      "20",
      "20",
      "2026-11-25 15:00:00",
      "เติมเงินแล้ว",
      "a",
    ],
  ];
  const withdrawRows = [
    [
      "2026-11-25 09:00:00",
      "bot",
      "cc",
      "",
      "500000",
      "",
      "",
      "",
      "",
      "500000",
      "cc2pay/CC2PAY Auto/9779304378",
      "1",
      "2026-11-25 09:00:00",
      "เรียบร้อย",
      "a",
    ],
    [
      "2026-11-25 18:00:00",
      "bot",
      "cc",
      "",
      "181690",
      "",
      "",
      "",
      "",
      "181690",
      "CC2PAY Auto/9779304378",
      "1",
      "2026-11-25 18:00:00",
      "เรียบร้อย",
      "a",
    ],
    [
      "2026-11-25 12:00:00",
      "user",
      "พงศ์นรินทร์",
      "",
      "500",
      "",
      "",
      "",
      "",
      "480",
      "kbank/พงศ์นรินทร์ ...(5 )/2241163760",
      "480",
      "2026-11-25 12:00:00",
      "เรียบร้อย",
      "a",
    ],
    [
      "2026-11-24 12:00:00",
      "user",
      "พงศ์นรินทร์",
      "",
      "999",
      "",
      "",
      "",
      "",
      "999",
      "kbank/พงศ์นรินทร์ ...(5 )/2241163760",
      "999",
      "2026-11-24 12:00:00",
      "เรียบร้อย",
      "a",
    ],
    [
      "2026-11-25 13:00:00",
      "user",
      "พงศ์นรินทร์",
      "",
      "70",
      "",
      "",
      "",
      "",
      "70",
      "kbank/พงศ์นรินทร์ ...(5 )/2241163760",
      "70",
      "2026-11-25 13:00:00",
      "ยกเลิก",
      "a",
    ],
    [
      "2026-11-25 14:00:00",
      "user",
      "ตัด",
      "",
      "40",
      "",
      "",
      "",
      "",
      "0",
      "",
      "0",
      "2026-11-25 14:00:00",
      "เรียบร้อย",
      "a",
    ],
  ];

  it("parses a real deposit page from the bookmarklet", () => {
    installPage(
      "Matching WingClub",
      wingDepositHeaders,
      depositRows,
      ["2026-11-25 00:00", "2026-11-26 00:00"],
      "รายการเติมเงิน",
    );
    const run = runBookmarklet("deposit");
    run.listeners[0]?.({
      origin: "https://ledger.example",
      source: run.popup,
      data: {
        v: 1,
        type: "bo-ready",
        nonce: new URL(
          String((run.fakeWindow.open.mock.calls as unknown as unknown[][])[0]?.[0]),
        ).searchParams.get("nonce"),
      },
    });
    const payload = run.popup.postMessage.mock.calls[0]?.[0].payload;
    expect(payload.depositFilter).toMatchObject({ day: "2026-11-25", included: 3, excluded: 3 });
    expect(payload.headers[1]).toBe("ยอดเงิน");
    expect(payload.rows).toEqual([
      ["to:ktb 5200703158/พันธ์ทิพย์ ศูนย์อย(20)", "1000", "1"],
      ["to:kbank 2211233640/สุกัญญา", "100", "2"],
    ]);
    expect(payload.title.length).toBeLessThanOrEqual(300);
    expect(String(payload.title)).not.toMatch(/h1|h2/);
  });

  it("parses withdrawals as ยอดถอน, drops other days, and reports CC2PAY", () => {
    installPage(
      "Matching WingClub",
      wingWithdrawHeaders,
      withdrawRows,
      ["2026-11-25 00:00", "2026-11-26 00:00"],
      "รายการถอน",
    );
    const run = runBookmarklet("withdraw");
    run.listeners[0]?.({
      origin: "https://ledger.example",
      source: run.popup,
      data: {
        v: 1,
        type: "bo-ready",
        nonce: new URL(
          String((run.fakeWindow.open.mock.calls as unknown as unknown[][])[0]?.[0]),
        ).searchParams.get("nonce"),
      },
    });
    const payload = run.popup.postMessage.mock.calls[0]?.[0].payload;
    expect(payload.withdrawalDay).toBe("2026-11-25");
    expect(payload.headers).toEqual(["โอนจากธนาคาร", "ยอดถอน", "n"]);
    expect(payload.rows).toEqual([["kbank/พงศ์นรินทร์ ...(5 )/2241163760", "500", "1"]]);
    expect(payload.ccpaySkipped).toEqual({ count: 2, total: 681690 });
    expect(payload.creditCut).toEqual({ total: 40, count: 1 });
    expect(JSON.stringify(payload.rows)).not.toMatch(/cc2pay/i);
    const plan = planDirectImport(
      "withdraw",
      payload,
      [acc("อรุณ BBL 1111224378"), acc("พงศ์นรินทร์ KBANK 2241163760")],
      Date.now(),
    );
    expect(plan.tab).toBe("25/11/69");
    expect(plan.totals).toEqual([{ name: "พงศ์นรินทร์ KBANK 2241163760", amount: 500 }]);
    expect(plan.unmatched).toEqual([]);
    expect(plan.ccpaySkipped).toEqual({ count: 2, total: 681690 });
    expect(
      describeDirectImport(plan, { written: 1, col: "AE", missingNames: [] }).message,
    ).toContain("CC2PAY");
  });

  it("prompts for a day only when the page has none, and truncates the title", () => {
    const asked = vi.fn((_message?: string, value?: string) => value || "2026-11-25");
    installPage("Matching WingClub", wingWithdrawHeaders, withdrawRows, [], "รายการถอน");
    const missing = runBookmarklet("withdraw", "https://ledger.example", asked);
    expect(asked).toHaveBeenCalled();
    expect(String(asked.mock.calls[0]?.[1])).toBe("2026-11-25");
    expect(missing.fakeWindow.open).toHaveBeenCalled();
    const long = "x".repeat(400);
    const parsed = pushPayload.parse(
      buildCapturedPayload(
        "withdraw",
        ["Datetime", "โอนจากธนาคาร", "ยอดถอน"],
        [["2026-11-25 10:00:00", "kbank/พงศ์นรินทร์ ...(5 )/2241163760", "500"]],
        long,
        ["2026-11-25"],
        filters,
      ),
    );
    expect(parsed.title).toHaveLength(300);
    const invalid = pushInput.safeParse({
      kind: "deposit",
      payload: {
        ...parsed,
        title: "y".repeat(301),
        depositFilter: undefined,
        creditCut: undefined,
        withdrawalDay: undefined,
      },
    });
    expect(invalid.success).toBe(false);
    if (!invalid.success) expect(pushFieldError(invalid.error)).toContain("title");
  });
});

const wingDepositLabels = [
  "",
  "ID",
  "Refer",
  "เวลาโอน",
  "Username",
  "ชื่อ-นามสกุล",
  "type",
  "To",
  "ยอดเงิน",
  "Credit",
  "เวลาเติม",
  "สถานะ",
  "แอดมิน",
];
const toKtb = "to:ktb 5380527361/กคพร สายสุภา(5)";
const toKbank = "to:kbank 2211233640/สุกัญญา";
const wingDepositRows = [
  ["", "1", "r1", "2026-11-26 07:04:00", "u1", "กคพร", "auto-d", toKtb, "100.01", "0.41 > 100.42", "2026-11-26 07:05:02", "เติม\u200bเงินแล้ว", "แอดมิน"],
  ["", "2", "r2", "2026-11-26 08:00:00", "u2", "สุกัญญา", "direct", toKbank, "50", "1 > 51", "2026-11-26 08:01:00", "เติมเงินแล้ว", "a"],
  ["", "3", "r3", "0000-00-00 00:00:00", "u3", "โบนัส", "bonus-com", "", "40", "0", "2026-11-26 09:00:00", "เติมเงินแล้ว", "a"],
  ["", "4", "r4", "2026-11-26 10:00:00", "u4", "สุกัญญา", "auto-d", toKbank, "70", "0", "2026-11-26 10:01:00", "รอดำเนินการ", "a"],
  ["", "5", "r5", "2026-11-25 23:50:00", "u5", "สุกัญญา", "auto-d", toKbank, "80", "0", "2026-11-26 00:10:00", "เติมเงินแล้ว", "a"],
  ["", "6", "r6", "2026-11-25 01:00:00", "u6", "สุกัญญา", "direct", toKbank, "30", "0", "2026-11-25 01:02:00", "เติมเงินแล้ว", "a"],
  ["", "7", "r7", "2026-11-26 11:00:00", "u7", "สุกัญญา", "direct", toKbank, "20", "0", "2026-11-26 11:01:00", "  เติมเงินแล้ว  ", "a"],
  ["", "8", "r8", "2026-11-26 12:00:00", "u8", "สุกัญญา", "direct", "no-account", "10", "0", "2026-11-26 12:01:00", "เติมเงินแล้ว", "a"],
];

function tableWith(
  headerRows: ({ text: string; colspan?: number } | string)[][],
  body: string[][],
) {
  const table = document.createElement("table");
  const head = document.createElement("thead");
  for (const labels of headerRows) {
    const tr = document.createElement("tr");
    for (const label of labels) {
      const th = document.createElement("th");
      if (typeof label === "string") th.textContent = label;
      else {
        th.textContent = label.text;
        if (label.colspan) th.colSpan = label.colspan;
      }
      tr.appendChild(th);
    }
    head.appendChild(tr);
  }
  const tbody = document.createElement("tbody");
  for (const row of body) {
    const tr = document.createElement("tr");
    for (const value of row) {
      const td = document.createElement("td");
      td.textContent = value;
      tr.appendChild(td);
    }
    tbody.appendChild(tr);
  }
  table.append(head, tbody);
  return table;
}

function decoyDeposit(amount: string, count: number) {
  return tableWith(
    [wingDepositLabels],
    Array.from({ length: count }, (_, index) => [
      "",
      String(index),
      "decoy",
      "2026-11-26 01:00:00",
      "u",
      "คนอื่น",
      "direct",
      toKbank,
      amount,
      "0",
      "2026-11-26 01:01:00",
      "เติมเงินแล้ว",
      "a",
    ]),
  );
}

function installRange() {
  const stray = document.createElement("input");
  stray.value = "2026-11-01";
  const range = document.createElement("div");
  const to = document.createElement("input");
  to.name = "date_to";
  to.value = "2026-11-27 00:00";
  const from = document.createElement("input");
  from.name = "date_from";
  from.value = "2026-11-26 00:00";
  range.append(to, from);
  document.body.append(stray, range);
}

describe("WingClub column alignment", () => {
  it.each([
    {
      kind: "deposit" as const,
      headers: ["เวลาเติม", "From", "To", "ยอดเงิน", "สถานะ"],
      rows: [["2026-11-26 12:00:00", "bbl/ผู้โอน/1234567890", toKtb, "100", "เติมเงินแล้ว"]],
      expected: [[toKtb, "100", "1"]],
      skipped: undefined,
    },
    {
      kind: "withdraw" as const,
      headers: ["Datetime", "บัญชีผู้รับ", "โอนจากธนาคาร", "ยอดถอน", "สถานะ"],
      rows: [
        ["2026-11-26 12:00:00", "bbl/ผู้รับ/1234567890", "ktb/ต้นทาง/9876543210", "200", "เรียบร้อย"],
        ["2026-11-26 13:00:00", "bbl/ผู้รับ/1234567890", "cc2pay/Auto/1111111111", "300", "เรียบร้อย"],
      ],
      expected: [["ktb/ต้นทาง/9876543210", "200", "1"]],
      skipped: { count: 1, total: 300 },
    },
  ])("captures the WingClub account column on the $kind page", ({ kind, headers, rows, expected, skipped }) => {
    installPage("Matching WingClub", headers, rows, ["2026-11-26"]);
    const { fakeWindow, listeners, popup } = runBookmarklet(kind);
    expect(fakeWindow.open).toHaveBeenCalledOnce();
    const nonce = new URL(String((fakeWindow.open.mock.calls as unknown as unknown[][])[0]?.[0])).searchParams.get("nonce");
    listeners[0]?.({ origin: "https://ledger.example", source: popup, data: { v: 1, type: "bo-ready", nonce } });
    const payload = pushPayload.parse(popup.postMessage.mock.calls[0]?.[0].payload);
    expect(payload.rows).toEqual(expected);
    expect(payload.ccpaySkipped).toEqual(skipped);
  });

  it("repairs a flattened colspan header and reports why rows were left out", () => {
    const payload = pushPayload.parse(
      buildCapturedPayload(
        "deposit",
        ["รายการ", ...wingDepositLabels],
        wingDepositRows,
        "รายการเติมเงิน",
        ["2026-11-26 00:00", "2026-11-27 00:00"],
        filters,
      ),
    );
    expect(payload.depositFilter).toMatchObject({
      day: "2026-11-26",
      included: 3,
      excluded: 5,
      otherDay: 2,
      status: 1,
      bonus: 1,
      noAccount: 1,
    });
    expect(payload.rows).toEqual([
      [toKtb, "100.01", "1"],
      [toKbank, "70", "2"],
    ]);
    expect(payload.depositFilter?.sampleReason).toBe("คนละวัน");
    expect(payload.depositFilter?.sample).toContain("2026-11-25");
    expect(payload.depositFilter?.byDay).toEqual([
      { day: "2026-11-26", count: 3 },
      { day: "2026-11-25", count: 2 },
    ]);
    expect(payload.crossDay?.count).toBe(2);
    const result = describeDirectImport(
      planDirectImport("deposit", payload, [...accounts, acc("กคพร KTB 5380527361")], Date.now()),
      { written: 0, col: "AD", missingNames: [], cross: { added: 2, skipped: 0, missing: [], unresolved: [] } },
    );
    expect(result.level).toBe("partial");
    expect(result.ok).toBe(false);
    expect(result.message).toContain("ยังไม่ลงบัญชี");
    expect(result.message).toContain("คนละวัน 2");
    expect(result.message).toContain("สถานะไม่ใช่เติมเงินแล้ว 1");
    expect(result.message).toContain("โบนัส 1");
    expect(result.message).toContain("ไม่มีบัญชี/To ไม่ตรง 1");
    expect(result.message).not.toMatch(/^บันทึกฝากแล้ว/);
  });

  it("detects columns from cell patterns when the headers are unnamed", () => {
    const payload = pushPayload.parse(
      buildCapturedPayload(
        "deposit",
        ["a", "b", "c", "d", "e"],
        [
          ["2026-11-26 07:04:00", "2026-11-26 07:05:00", "เติมเงินแล้ว", toKtb, "100.01"],
          ["2026-11-26 08:00:00", "2026-11-26 08:01:00", "เติมเงินแล้ว", toKbank, "50"],
        ],
        "รายการเติมเงิน",
        ["2026-11-26"],
        filters,
      ),
    );
    expect(payload.depositFilter).toMatchObject({ day: "2026-11-26", included: 2, excluded: 0 });
    expect(payload.rows).toEqual([
      [toKtb, "100.01", "1"],
      [toKbank, "50", "1"],
    ]);
  });

  it("stops with the headers and a sample row when the grid cannot be read", () => {
    installPage(
      "Matching WingClub",
      ["เวลาโอน", "เวลาเติม", "สถานะ", "To", "ยอดเงิน"],
      [
        ["aa", "bb", "cc", "dd", "ee"],
        ["ff", "gg", "hh", "ii", "jj"],
        ["kk", "ll", "mm", "nn", "oo"],
      ],
      ["2026-11-26 00:00", "2026-11-27 00:00"],
    );
    const run = runBookmarklet("deposit");
    expect(run.fakeWindow.open).not.toHaveBeenCalled();
    const text = document.getElementById("tt-bo-direct")?.textContent ?? "";
    expect(text).toContain("หัวตาราง");
    expect(text).toContain("aa");
    expect(text).toContain("เวลาโอน");
  });

  it("reads the visible deposit grid, not a cloned header or a hidden larger table", () => {
    document.title = "Matching WingClub";
    document.body.replaceChildren();
    const hidden = decoyDeposit("77777", 40);
    hidden.className = "fixedHeader-floating";
    hidden.style.display = "none";
    const scroll = document.createElement("div");
    scroll.className = "dataTables_scrollHead";
    scroll.appendChild(decoyDeposit("88888", 30));
    const real = tableWith(
      [[{ text: "รายการเติมเงิน", colspan: wingDepositLabels.length }], wingDepositLabels],
      wingDepositRows,
    );
    const kept = real.tBodies[0]?.rows[0];
    const control = kept?.cells[0];
    const admin = kept?.cells[12];
    for (const cell of [control, admin]) {
      const hiddenText = document.createElement("span");
      hiddenText.style.display = "none";
      hiddenText.textContent = "bonus";
      cell?.appendChild(hiddenText);
    }
    document.body.append(hidden, scroll, real);
    installRange();
    const read = readWingClub("deposit", document, {});
    expect(read.problem).toBe("");
    expect(read.headers[3]).toBe("เวลาโอน");
    expect(read.headers[7]).toBe("To");
    expect(read.headers[11]).toBe("สถานะ");
    expect(read.rows).toHaveLength(8);
    expect(read.rows[0]?.[0]).toBe("");
    expect(read.rows[0]?.[3]).toBe("2026-11-26 07:04:00");
    expect(read.rows[0]?.[12]).toBe("แอดมิน");
    expect(read.dateValues[0]).toContain("2026-11-26");
    expect(read.rows.some((row) => row.join(" ").includes("77777"))).toBe(false);
    expect(read.rows.some((row) => row.join(" ").includes("88888"))).toBe(false);
    const run = runBookmarklet("deposit");
    run.listeners[0]?.({
      origin: "https://ledger.example",
      source: run.popup,
      data: {
        v: 1,
        type: "bo-ready",
        nonce: new URL(String((run.fakeWindow.open.mock.calls as unknown as unknown[][])[0]?.[0])).searchParams.get("nonce"),
      },
    });
    const payload = run.popup.postMessage.mock.calls[0]?.[0].payload;
    expect(payload.depositFilter).toMatchObject({ day: "2026-11-26", included: 3, excluded: 5, bonus: 1 });
    expect(payload.rows).toEqual([
      [toKtb, "100.01", "1"],
      [toKbank, "70", "2"],
    ]);
    expect(JSON.stringify(payload.rows)).not.toContain("77777");
    expect(JSON.stringify(payload.rows)).not.toContain("88888");
  });

  it("uses the underlying destination when WingClub renders the To cell without its account number", () => {
    document.body.replaceChildren();
    const headers = [
      "ID", "Refer", "เวลาโอน", "Username", "ชื่อ-นามสกุล", "รายละเอียด",
      "To", "", "ยอดเงิน", "Credit", "เวลาเติม", "สถานะ", "แอดมิน", "",
    ];
    const data = [
      ...Array.from({ length: 81 }, (_, i) => ({
        cells: [String(i), "r", "0000-00-00 00:00:00", "u", "", "bonus-com", "", "", "9", "", "2026-11-26 23:50:00", "เติมเงินแล้ว", "", ""],
        toaccount: "",
      })),
      { cells: ["82", "r82", "2026-11-26 22:00:00", "u", "", "direct", "<b>KTB</b>", "", "100", "", "2026-11-26 22:01:00", "เติมเงินแล้ว", "", ""], toaccount: "123-456-7890", tobank: "ktb" },
      { cells: ["83", "r83", "0000-00-00 00:00:00", "u", "", "SOS", "", "", "25", "", "2026-11-26 22:01:00", "เติมเงินแล้ว", "", ""], toaccount: "" },
    ];
    const table = tableWith([headers], data.slice(0, 10).map((row) => row.cells));
    document.body.append(table);
    installRange();
    const $ = Object.assign(
      () => ({ DataTable: () => ({
        columns: () => ({ header: () => ({ toArray: () => Array.from(table.tHead!.rows[0]!.cells) }) }),
        rows: () => ({ data: () => ({ toArray: () => data }) }),
        cells: (_rows: null, col: number) => ({
          render: () => ({ toArray: () => data.map((row) => row.cells[col]) }),
        }),
      }) }),
      { fn: { dataTable: { isDataTable: () => true } } },
    );
    const run = runBookmarklet("deposit", "https://ledger.example", () => null, $);
    expect(run.fakeWindow.open).toHaveBeenCalledOnce();
    const nonce = new URL(String((run.fakeWindow.open.mock.calls as unknown as unknown[][])[0]?.[0])).searchParams.get("nonce");
    run.listeners[0]?.({ origin: "https://ledger.example", source: run.popup, data: { v: 1, type: "bo-ready", nonce } });
    const payload = pushPayload.parse(run.popup.postMessage.mock.calls[0]?.[0].payload);
    expect(payload.depositFilter).toMatchObject({ included: 1, bonus: 81, noAccount: 1 });
    expect(payload.floating).toEqual({ count: 1, total: 25 });
    const plan = planDirectImport("deposit", payload, [acc("บัญชีทดสอบ KTB 1234567890")], Date.now());
    expect(plan.totals).toEqual([{ name: "บัญชีทดสอบ KTB 1234567890", amount: 100 }]);
  });

  it("keeps bare To account numbers and allows a floating-only summary", () => {
    const normal = [...wingDepositRows[0]!];
    normal[7] = "123-456-7890";
    const floating = [...normal];
    floating[3] = "0000-00-00 00:00:00";
    floating[7] = "";
    floating[8] = "25";
    const capture = (rows: string[][]) => pushPayload.parse(buildCapturedPayload(
      "deposit", wingDepositLabels, rows, "รายการเติมเงิน", ["2026-11-26"], filters,
    ));
    expect(capture([normal, floating]).rows).toEqual([["to: 1234567890/", "100.01", "1"]]);
    const plan = planDirectImport("deposit", capture([floating]), [], Date.now());
    expect(plan.totals).toEqual([]);
    expect(plan.floating).toEqual({ total: 25, count: 1 });
  });

  it("reports no regular deposits for a valid bonus-only grid", () => {
    expect(() => buildCapturedPayload(
      "deposit", wingDepositLabels, [wingDepositRows[2]!],
      "รายการเติมเงิน", ["2026-11-26"], filters,
    )).toThrow("ไม่มีรายการฝากให้บันทึก");
  });

  it("reads a large deposit grid in bulk only after identifying the visible table", () => {
    document.body.replaceChildren();
    const hidden = decoyDeposit("99999", 2);
    hidden.style.display = "none";
    const real = tableWith([wingDepositLabels], wingDepositRows.slice(0, 1));
    document.body.append(hidden, real);
    installRange();
    const rows = Array.from({ length: 7_998 }, () => {
      const row = [...wingDepositRows[0]!];
      row[7] = `<span style="display:none">ข้อมูลซ่อน</span><b>${toKtb}</b>`;
      return row;
    });
    rows.push(
      [...wingDepositRows[2]!],
      ["", "9", "r9", "0000-00-00 00:00:00", "u9", "ทดสอบ", "direct", "", "25", "0", "2026-11-26 12:01:00", "เติมเงินแล้ว", "a"],
    );
    const cell = vi.fn((_row: number, col: number) => ({
      node: () => null,
      data: () => rows[0]?.[col],
    }));
    const cells = vi.fn((_rows: null, col: number) => ({
      render: () => ({ toArray: () => rows.map((row) => row[col]) }),
    }));
    const dataTable = vi.fn(() => ({
      columns: () => ({ header: () => ({ toArray: () => Array.from(real.tHead!.rows[0]!.cells) }) }),
      rows: () => ({ indexes: () => ({ toArray: () => rows.map((_, index) => index) }) }),
      row: () => ({ node: () => null }),
      cell,
      cells,
    }));
    const $ = Object.assign(
      () => ({ DataTable: dataTable }),
      { fn: { dataTable: { isDataTable: () => true } } },
    );
    const read = readWingClub("deposit", document, { jQuery: $ });
    expect(read.rows).toHaveLength(8_000);
    expect(read.rows[7_997]?.[7]).toBe(toKtb);
    const payload = buildCapturedPayload(
      "deposit", read.headers, read.rows, "รายการเติมเงิน", read.dateValues, filters,
    );
    expect(payload.rows).toEqual([[toKtb, "799879.98", "7998"]]);
    expect(payload.depositFilter).toMatchObject({ included: 7_998, bonus: 1, noAccount: 1 });
    expect(payload.floating).toEqual({ total: 25, count: 1 });
    expect(dataTable).toHaveBeenCalledOnce();
    expect(cell).not.toHaveBeenCalled();
    expect(cells).toHaveBeenCalledTimes(wingDepositLabels.length);
    expect(cells).toHaveBeenCalledWith(null, 7, { search: "applied", page: "all" });
  });

  it("uses the DataTables API for every page and skips CC2PAY on the withdraw grid", () => {
    document.title = "Matching WingClub";
    document.body.replaceChildren();
    const hidden = decoyDeposit("77777", 20);
    hidden.style.display = "none";
    const plain = decoyDeposit("66666", 15);
    const withdrawLabels = ["Datetime", "Username", "", "ยอดถอน", "โอนจากธนาคาร", "ยอดโอนได้", "สถานะ", "แอดมิน"];
    const bank = "kbank/พงศ์นรินทร์ ...(5 )/2241163760";
    const apiRows = [
      ["2026-11-26 12:00:00", "user", "chang", "500", bank, "480", "เรียบร้อย\u200b", "a"],
      ["2026-11-26 09:00:00", "bot", "chang", "681690", "cc2pay/CC2PAY Auto/9779304378", "1", "เรียบร้อย", "a"],
      ["2026-11-25 12:00:00", "user", "chang", "999", bank, "999", "เรียบร้อย", "a"],
      ["2026-11-26 13:00:00", "user", "chang", "70", bank, "70", "ยกเลิก", "a"],
      ["2026-11-26 14:00:00", "cut", "chang", "40", "", "0", "เรียบร้อย", "a"],
    ];
    const real = tableWith(
      [[{ text: "ถอน", colspan: withdrawLabels.length }], withdrawLabels],
      [["2026-11-26 01:00:00", "junk", "chang", "99999", bank, "1", "เรียบร้อย", "a"]],
    );
    document.body.append(hidden, plain, real);
    installRange();
    const $ = Object.assign(
      (_node: Element) => ({
        DataTable: () => ({
          columns: () => ({
            header: () => ({
              toArray: () =>
                withdrawLabels.map((text) => {
                  const th = document.createElement("th");
                  th.textContent = text;
                  return th;
                }),
            }),
          }),
          cells: (_rows: null, col: number) => ({
            render: () => ({ toArray: () => apiRows.map((row) => row[col]) }),
          }),
        }),
      }),
      { fn: { dataTable: { isDataTable: (node: Element) => node === real } } },
    );
    const read = readWingClub("withdraw", document, { jQuery: $ });
    expect(read.headers[3]).toBe("ยอดถอน");
    expect(read.headers[2]).toBe("");
    expect(read.rows).toHaveLength(5);
    expect(read.rows.some((row) => row.join(" ").includes("99999"))).toBe(false);
    expect(read.rows.some((row) => row.join(" ").includes("66666"))).toBe(false);
    expect(read.dateValues[0]).toContain("2026-11-26");
    const run = runBookmarklet("withdraw", "https://ledger.example", () => null, $);
    run.listeners[0]?.({
      origin: "https://ledger.example",
      source: run.popup,
      data: {
        v: 1,
        type: "bo-ready",
        nonce: new URL(String((run.fakeWindow.open.mock.calls as unknown as unknown[][])[0]?.[0])).searchParams.get("nonce"),
      },
    });
    const payload = run.popup.postMessage.mock.calls[0]?.[0].payload;
    expect(payload.withdrawalDay).toBe("2026-11-26");
    expect(payload.headers).toEqual(["โอนจากธนาคาร", "ยอดถอน", "n"]);
    expect(payload.rows).toEqual([[bank, "500", "1"]]);
    expect(payload.ccpaySkipped).toEqual({ count: 1, total: 681690 });
    expect(payload.creditCut).toEqual({ total: 40, count: 1 });
    expect(payload.skipReport).toMatchObject({ otherDay: 1, status: 1, bonus: 0, noAccount: 0 });
    expect(JSON.stringify(payload)).not.toContain("99999");
    expect(JSON.stringify(payload)).not.toContain("66666");
    expect(JSON.stringify(payload.rows)).not.toMatch(/cc2pay/i);
  });
});
