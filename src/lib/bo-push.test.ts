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
  pushPayload,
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
  it("uses one page date, otherwise the only fill day", () => {
    expect(pageDepositDay(["2026-10-16", "2026-10-16"], depositHeaders, depositRows)).toBe(
      "2026-10-16",
    );
    expect(pageDepositDay([], depositHeaders, [depositRows[0]!])).toBe("2026-10-16");
    const nextDay = depositRows.map((row, index) =>
      index ? row : row.map((cell, column) => (column === 1 ? "2026-10-17 05:00:00" : cell)),
    );
    expect(() => pageDepositDay(["2026-10-16", "2026-10-17"], depositHeaders, depositRows)).toThrow(
      "หลายวัน",
    );
    expect(() => pageDepositDay([], depositHeaders, nextDay)).toThrow("หลายวัน");
    expect(() => pageDepositDay(["2026-10-17"], depositHeaders, [depositRows[0]!])).toThrow(
      "เวลาเติม",
    );
  });
  it("rejects the wrong WingClub page", () => {
    expect(directPageProblem("deposit", WINGCLUB_ORIGIN, "ระบบ รายการเติมเงิน")).toBeNull();
    expect(directPageProblem("withdraw", WINGCLUB_ORIGIN, "รายการถอน")).toBeNull();
    expect(directPageProblem("deposit", "https://evil.example", "รายการเติมเงิน")).toMatch(
      /WingClub/,
    );
    expect(directPageProblem("deposit", WINGCLUB_ORIGIN, "รายการถอน")).toMatch(/รายการเติมเงิน/);
    expect(directPageProblem("withdraw", WINGCLUB_ORIGIN, "รายการเติมเงิน")).toMatch(/รายการถอน/);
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

function installPage(title: string, headers: string[], rows: string[][], dates: string[] = []) {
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
    input.type = "date";
    input.value = date;
    document.body.appendChild(input);
  }
}

function runBookmarklet(kind: "deposit" | "withdraw", origin = "https://ledger.example") {
  const popup = { postMessage: vi.fn(), focus: vi.fn(), closed: false };
  const listeners: ((event: { origin: string; source: unknown; data: unknown }) => void)[] = [];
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
    setTimeout: () => 1,
    clearTimeout: () => {},
    jQuery: undefined,
  };
  const code = directBookmarklet(kind, origin).replace(/^javascript:/, "");
  new Function("document", "window", code)(document, fakeWindow);
  return { popup, listeners, fakeWindow };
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
  it("stops on the wrong page, another site, and a multi-day withdrawal table", () => {
    installPage("แดชบอร์ด", depositHeaders, depositRows, ["2026-10-16"]);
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
    };
    new Function(
      "document",
      "window",
      directBookmarklet("deposit", "https://ledger.example").replace(/^javascript:/, ""),
    )(document, other);
    expect(other.open).not.toHaveBeenCalled();
    expect(document.getElementById("tt-bo-direct")?.textContent).toContain("WingClub");
    installPage(
      "รายการถอน",
      ["Datetime", "โอนจากธนาคาร", "ยอดโอนได้"],
      [
        ["2026-10-16 10:00:00", "BBL/อัครพล/0988423331", "10"],
        ["2026-10-17 10:00:00", "BBL/อัครพล/0988423331", "10"],
      ],
    );
    const many = runBookmarklet("withdraw");
    expect(many.fakeWindow.open).not.toHaveBeenCalled();
    expect(document.getElementById("tt-bo-direct")?.textContent).toContain("หลายวัน");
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
      "รายการถอน",
      ["Datetime", "โอนจากธนาคาร", "ยอดถอน", "ยอดโอนได้"],
      [["2026-10-16 10:00:00", "BBL/อัครพล กันธา ( 2 )/0988423331", "200", "200"]],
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
  });
});
