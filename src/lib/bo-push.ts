// One-click WingClub capture. Filtering matches the clipboard bookmarklets.
// buildCapturedPayload takes filters as an argument so its source stays self-contained
// after the production minifier renames locals; the bookmarklet string supplies them.
import { z } from "zod";
import {
  filterCrossDay,
  filterDeposits,
  filterFloating,
  crossDayEntries,
  aggregate,
  importDay,
  type BoKind,
  type BoPayload,
  type CrossDayItem,
} from "./backoffice";
import { fmtBaht, isDailyTab, toNum, type MasterAccount } from "./ledger";
import { WINGCLUB_ORIGIN } from "./bo-push-route";

const dayText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const crossItem = z.object({
  xferDay: dayText,
  doneDay: dayText.optional(),
  xferTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
  doneTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/)
    .optional(),
  amount: z.number().positive().max(100_000_000),
  acc: z.string().max(300),
  ref: z.string().max(100),
});
export const pushPayload = z.object({
  capturedAt: z.number().int(),
  withdrawalDay: dayText.optional(),
  title: z.string().max(300),
  headers: z.array(z.string().max(200)).max(40),
  rows: z.array(z.array(z.string().max(500)).max(12)).max(600),
  summed: z.literal(true),
  creditCut: z
    .object({
      total: z.number().min(0).max(100_000_000),
      count: z.number().int().min(0).max(100_000),
    })
    .optional(),
  ccpaySkipped: z
    .object({
      total: z.number().min(0).max(100_000_000),
      count: z.number().int().min(0).max(100_000),
    })
    .optional(),
  floating: z
    .object({
      total: z.number().min(0).max(100_000_000),
      count: z.number().int().min(0).max(100_000),
    })
    .optional(),
  depositFilter: z
    .object({
      version: z.literal(1),
      day: dayText,
      included: z.number().int().min(0).max(100_000),
      excluded: z.number().int().min(0).max(100_000),
      otherDay: z.number().int().min(0).max(100_000).optional(),
      status: z.number().int().min(0).max(100_000).optional(),
      bonus: z.number().int().min(0).max(100_000).optional(),
      noAccount: z.number().int().min(0).max(100_000).optional(),
      byDay: z
        .array(
          z.object({
            day: z.string().max(40),
            count: z.number().int().min(0).max(100_000),
          }),
        )
        .max(40)
        .optional(),
      sample: z.string().max(500).optional(),
      sampleReason: z.string().max(80).optional(),
    })
    .optional(),
  skipReport: z
    .object({
      otherDay: z.number().int().min(0).max(100_000),
      status: z.number().int().min(0).max(100_000),
      bonus: z.number().int().min(0).max(100_000),
      noAccount: z.number().int().min(0).max(100_000),
      byDay: z
        .array(
          z.object({
            day: z.string().max(40),
            count: z.number().int().min(0).max(100_000),
          }),
        )
        .max(40),
      sample: z.string().max(500),
      sampleReason: z.string().max(80),
    })
    .optional(),
  crossDay: z
    .object({
      total: z.number().min(0).max(100_000_000),
      count: z.number().int().min(0).max(200),
      items: z.array(crossItem).max(200).optional(),
    })
    .optional(),
});
export const pushInput = z.object({ kind: z.enum(["deposit", "withdraw"]), payload: pushPayload });
export type PushPayload = z.infer<typeof pushPayload>;

/** Name the first schema field that rejected a bookmarklet payload. */
export function pushFieldError(error: { issues: readonly { path: readonly PropertyKey[] }[] }) {
  const field =
    (error.issues[0]?.path ?? [])
      .map(String)
      .filter((part) => part && part !== "payload")
      .join(".") || "payload";
  return `ข้อมูลจากหน้าเว็บไม่ถูกต้อง (${field}) — กดบุ๊กมาร์กอีกครั้ง`;
}

export type DirectPlan = {
  kind: BoKind;
  day: string;
  tab: string;
  totals: { name: string; amount: number }[];
  transactions: number;
  total: number;
  unmatched: { cell: string; amount: number }[];
  excluded: number;
  skip?: {
    otherDay: number;
    status: number;
    bonus: number;
    noAccount: number;
    byDay: { day: string; count: number }[];
    sample: string;
    sampleReason: string;
  };
  columnsOk: boolean;
  creditCut?: { total: number; count: number };
  ccpaySkipped?: { total: number; count: number };
  floating?: { total: number; count: number };
  crossDay: {
    xferDay: string;
    doneDay?: string;
    xferTime?: string;
    doneTime?: string;
    amount: number;
    name: string;
    ref: string;
  }[];
};

export type PushLevel = "ok" | "partial" | "error";
export type PushResult = { ok: boolean; level: PushLevel; message: string };

const FRESH_MS = 10 * 60_000;
const SKEW_MS = 2 * 60_000;

/** Buddhist day-tab name for the calendar day the rows belong to. */
export function tabForIso(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return "";
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 2000 || year > 2200) return "";
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return "";
  return `${m[3]}/${m[2]}/${String((year + 543) % 100).padStart(2, "0")}`;
}

/**
 * Self-contained. The chosen day is the from-date of the page's datetime range.
 * WingClub's to-date is exclusive (26 00:00 -> 27 00:00 is day 26), so the
 * from-field is passed first and a following to-field never replaces it.
 * With no range, a table that sits on one day supplies that day. Mixed days do not throw.
 */
export function pageDepositDay(values: string[], headers: string[], rows: string[][]) {
  const stampDay = (value: string) => {
    const text = (value || "").trim();
    const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T]|$)/);
    const local = text.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T]|$)/);
    let year = iso ? Number(iso[1]) : local ? Number(local[3]) : 0;
    const month = iso ? Number(iso[2]) : local ? Number(local[2]) : 0;
    const day = iso ? Number(iso[3]) : local ? Number(local[1]) : 0;
    if (!year) return "";
    if (year > 2400) year -= 543;
    if (year < 2000 || year > 2200) return "";
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    )
      return "";
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  };
  const listed: string[] = [];
  for (const value of values) {
    const day = stampDay(value);
    if (day) listed.push(day);
  }
  if (listed.length) return listed[0] ?? "";
  const h = headers.map((header) => header.replace(/\s+/g, "").toLowerCase());
  const depositPage = h.some((header) => header.includes("เวลาเติม"));
  const xferCol = h.findIndex((header) => header.includes("เวลาโอน"));
  const fillCol = h.findIndex((header) => header.includes("เวลาเติม"));
  const dateCol = h.findIndex((header) => header === "datetime");
  const days = new Set<string>();
  for (const row of rows) {
    const day = depositPage
      ? stampDay(row[xferCol] || "") || stampDay(row[fillCol] || "")
      : dateCol >= 0
        ? stampDay(row[dateCol] || "")
        : "";
    if (day) days.add(day);
  }
  return days.size === 1 ? ([...days][0] ?? "") : "";
}

/**
 * Self-contained page check embedded in the bookmarklet.
 * The live WingClub title is generic, so the table headers identify the page.
 * An active รายการเติมเงิน / รายการถอน button is accepted when the table is not the other page.
 */
export function directPageProblem(
  kind: "deposit" | "withdraw",
  pageOrigin: string,
  headers: string[],
  activeLabel = "",
) {
  if (pageOrigin !== "https://wingclub.center789.com")
    return "เปิดบุ๊กมาร์กนี้บนเว็บหลังบ้าน WingClub (wingclub.center789.com) เท่านั้น";
  const labels = headers.map((header) => header.replace(/\s+/g, "").toLowerCase());
  const has = (needle: string) => labels.some((label) => label.includes(needle));
  const depositTable = labels.some((label) => label === "to") && has("เวลาเติม") && has("ยอดเงิน");
  const withdrawTable = has("datetime") && has("ยอดถอน") && has("โอนจากธนาคาร");
  const active = activeLabel.replace(/\s+/g, "");
  const depositButton = active.includes("รายการเติมเงิน") && !active.includes("รายการถอน");
  const withdrawButton = active.includes("รายการถอน") && !active.includes("รายการเติมเงิน");
  if (kind === "deposit") {
    if (withdrawTable && !depositTable)
      return "หน้านี้ไม่ใช่รายการเติมเงิน — เปิดหน้ารายการเติมเงิน เลือกวัน กด GO แล้วกดบุ๊กมาร์กฝาก";
    if (depositTable || depositButton) return null;
    return "หน้านี้ไม่ใช่รายการเติมเงิน — เปิดหน้ารายการเติมเงิน เลือกวัน กด GO แล้วกดบุ๊กมาร์กฝาก";
  }
  if (depositTable && !withdrawTable)
    return "หน้านี้ไม่ใช่รายการถอน — เปิดหน้ารายการถอน เลือกวัน กด GO แล้วกดบุ๊กมาร์กถอน";
  if (withdrawTable || withdrawButton) return null;
  return "หน้านี้ไม่ใช่รายการถอน — เปิดหน้ารายการถอน เลือกวัน กด GO แล้วกดบุ๊กมาร์กถอน";
}

type CaptureFilters = {
  pageDepositDay: (values: string[], headers: string[], rows: string[][]) => string;
  filterFloating: typeof filterFloating;
  filterCrossDay: typeof filterCrossDay;
};

/** WingClub rows for one chosen day, summed for the popup. Deposit day follows เวลาโอน when it is a real date. */
export function buildCapturedPayload(
  kind: BoKind,
  headers: string[],
  sourceRows: string[][],
  title: string,
  dateValues: string[],
  filters: CaptureFilters,
) {
  const stampDay = (value: string) => {
    const text = (value || "").trim();
    const iso = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T]|$)/);
    const local = text.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T]|$)/);
    let year = iso ? Number(iso[1]) : local ? Number(local[3]) : 0;
    const month = iso ? Number(iso[2]) : local ? Number(local[2]) : 0;
    const day = iso ? Number(iso[3]) : local ? Number(local[1]) : 0;
    if (!year) return "";
    if (year > 2400) year -= 543;
    if (year < 2000 || year > 2200) return "";
    const date = new Date(Date.UTC(year, month - 1, day));
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    )
      return "";
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  };
  const money = (value: string) =>
    Math.round(Math.abs(parseFloat((value || "").replace(/[^\d.-]/g, "")) || 0) * 100) / 100;
  const clean = (value: string) =>
    String(value ?? "")
      .replace(/[\u200B-\u200D\uFEFF\u2060]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  const headerLabel = (value: string) =>
    clean(value)
      .replace(/\s*:?\s*activate to sort[\s\S]*$/i, "")
      .replace(/[▲▼↑↓]+$/g, "")
      .replace(/[:：]\s*$/g, "")
      .trim();
  const keyOf = (value: string) => headerLabel(value).replace(/\s+/g, "").toLowerCase();
  const isDateText = (value: string) =>
    /^(?:0000-00-00|\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})(?:[ T]\d{2}:\d{2}(?::\d{2})?)?$/.test(
      clean(value),
    );
  const isMoney = (value: string) =>
    /^-?\d+(?:\.\d+)?$/.test(clean(value).replace(/,/g, "").replace(/บาท/g, ""));
  const isAccountCell = (value: string) =>
    /\/\s*\d[\d-]{5,}\s*$|\d[\d-]{5,}\s*\//.test(clean(value)) ||
    /^to\s*:/i.test(clean(value));
  const isAccountNumber = (value: string) => /^\d{6,20}$/.test(value.replace(/[ -]/g, ""));
  const knownStatus = (value: string, page: BoKind) => {
    const text = clean(value);
    const list =
      page === "withdraw"
        ? ["เรียบร้อย", "ยกเลิก", "รอดำเนินการ", "ไม่สำเร็จ", "ปฏิเสธ"]
        : ["เติมเงินแล้ว", "รอดำเนินการ", "ยกเลิก", "ปฏิเสธ", "ไม่สำเร็จ"];
    return list.some((item) => text.includes(item));
  };
  const columnRatio = (
    table: string[][],
    index: number,
    pred: (value: string) => boolean,
  ) => {
    let filled = 0;
    let hits = 0;
    for (const row of table.slice(0, 80)) {
      const value = clean(row[index] ?? "");
      if (!value) continue;
      filled++;
      if (pred(value)) hits++;
    }
    return filled ? hits / filled : -1;
  };
  const findCol = (labels: string[], pred: (key: string) => boolean) => {
    for (let index = 0; index < labels.length; index++) {
      if (pred(keyOf(labels[index] ?? ""))) return index;
    }
    return -1;
  };
  const mappingOk = (labels: string[], table: string[][]) => {
    if (kind === "deposit") {
      const xfer = findCol(labels, (key) => key.includes("เวลาโอน"));
      const fill = findCol(labels, (key) => key.includes("เวลาเติม"));
      const status = findCol(labels, (key) => key.includes("สถานะ"));
      const amount = findCol(labels, (key) => key.includes("ยอดเงิน"));
      const to = findCol(labels, (key) => key === "to");
      if (!table.length) return fill >= 0 || xfer >= 0 || to >= 0;
      if (xfer < 0 && fill < 0) return false;
      if (xfer >= 0 && columnRatio(table, xfer, isDateText) >= 0 && columnRatio(table, xfer, isDateText) < 0.5)
        return false;
      if (fill >= 0 && columnRatio(table, fill, isDateText) >= 0 && columnRatio(table, fill, isDateText) < 0.5)
        return false;
      const xferHas = xfer >= 0 && columnRatio(table, xfer, isDateText) >= 0.5;
      const fillHas = fill >= 0 && columnRatio(table, fill, isDateText) >= 0.5;
      if (!xferHas && !fillHas) return false;
      if (status >= 0 && columnRatio(table, status, () => true) >= 0 && columnRatio(table, status, (value) => knownStatus(value, "deposit")) === 0)
        return false;
      if (amount < 0 || columnRatio(table, amount, isMoney) < 0.5) return false;
      if (to >= 0) {
        const accountRatio = columnRatio(table, to, (value) => isAccountCell(value) || isAccountNumber(value));
        if (accountRatio >= 0 && accountRatio < 0.4) return false;
      }
      return true;
    }
    const date = findCol(labels, (key) => key === "datetime");
    const status = findCol(labels, (key) => key.includes("สถานะ"));
    const bank = findCol(labels, (key) => key.includes("โอนจากธนาคาร"));
    let amount = findCol(labels, (key) => key.includes("ยอดถอน"));
    if (amount < 0)
      amount = findCol(
        labels,
        (key) => key.includes("ยอดโอนได้") || key.includes("ยอดเงิน") || key === "amount",
      );
    if (!table.length) return date >= 0 && amount >= 0;
    if (date < 0 || columnRatio(table, date, isDateText) < 0.5) return false;
    if (amount < 0 || columnRatio(table, amount, isMoney) < 0.5) return false;
    if (bank >= 0 && columnRatio(table, bank, isAccountCell) >= 0 && columnRatio(table, bank, isAccountCell) < 0.4)
      return false;
    if (status >= 0 && columnRatio(table, status, () => true) >= 0 && columnRatio(table, status, (value) => knownStatus(value, "withdraw")) === 0)
      return false;
    return true;
  };
  const mappingScore = (labels: string[], table: string[][]) => {
    let score = 0;
    const add = (index: number, points: number) => {
      if (index >= 0) score += points;
    };
    if (kind === "deposit") {
      add(findCol(labels, (key) => key.includes("เวลาโอน")), 5);
      add(findCol(labels, (key) => key.includes("เวลาเติม")), 5);
      add(findCol(labels, (key) => key.includes("สถานะ")), 4);
      add(findCol(labels, (key) => key === "to"), 4);
      add(findCol(labels, (key) => key.includes("ยอดเงิน")), 4);
      add(findCol(labels, (key) => /refer|username|type|รายละเอียด|ชื่อ|โปร/.test(key)), 1);
    } else {
      add(findCol(labels, (key) => key === "datetime"), 5);
      add(findCol(labels, (key) => key.includes("ยอดถอน")), 5);
      add(findCol(labels, (key) => key.includes("โอนจากธนาคาร")), 4);
      add(findCol(labels, (key) => key.includes("สถานะ")), 3);
    }
    return score + labels.filter(Boolean).length / 100;
  };
  const contentHeaders = (table: string[][]) => {
    const width = table.reduce((max, row) => Math.max(max, row.length), 0);
    const labels = Array.from({ length: width }, () => "");
    const dateCols: number[] = [];
    for (let index = 0; index < width; index++) {
      if (columnRatio(table, index, isDateText) >= 0.5) dateCols.push(index);
    }
    if (kind === "deposit") {
      if (dateCols[0] != null) labels[dateCols[0]] = "เวลาโอน";
      if (dateCols[1] != null) labels[dateCols[1]] = "เวลาเติม";
    } else if (dateCols[0] != null) labels[dateCols[0]] = "Datetime";
    let statusAt = -1;
    let statusHits = 0;
    let accountAt = -1;
    let accountHits = 0;
    let amountAt = -1;
    let amountHits = 0;
    for (let index = 0; index < width; index++) {
      const statusScore = table
        .slice(0, 80)
        .filter((row) => knownStatus(row[index] ?? "", kind)).length;
      if (statusScore > statusHits) {
        statusHits = statusScore;
        statusAt = index;
      }
      const accountScore = table
        .slice(0, 80)
        .filter((row) => isAccountCell(row[index] ?? "")).length;
      if (accountScore > accountHits) {
        accountHits = accountScore;
        accountAt = index;
      }
    }
    if (statusAt >= 0) labels[statusAt] = "สถานะ";
    if (accountAt >= 0) labels[accountAt] = kind === "withdraw" ? "โอนจากธนาคาร" : "To";
    for (let index = 0; index < width; index++) {
      if (labels[index]) continue;
      const hits = table.slice(0, 80).filter((row) => isMoney(row[index] ?? "")).length;
      if (hits > amountHits) {
        amountHits = hits;
        amountAt = index;
      }
    }
    if (amountAt >= 0) labels[amountAt] = kind === "withdraw" ? "ยอดถอน" : "ยอดเงิน";
    for (let index = 0; index < width; index++) {
      if (labels[index]) continue;
      if (table.some((row) => /bonus|โบนัส/i.test(row[index] ?? ""))) labels[index] = "รายละเอียด";
    }
    return labels;
  };
  const repairColumns = (rawHeaders: string[], rawRows: string[][]) => {
    const table = rawRows.map((row) => row.map((cell) => clean(cell ?? "")));
    const labelled = rawHeaders.map((header) => headerLabel(header));
    if (mappingOk(labelled, table)) return { headers: labelled, rows: table };
    const width = table.reduce((max, row) => Math.max(max, row.length), 0);
    let best: { headers: string[]; score: number } | null = null;
    const consider = (candidate: string[]) => {
      if (!mappingOk(candidate, table)) return;
      const score = mappingScore(candidate, table);
      if (!best || score > best.score) best = { headers: candidate, score };
    };
    for (let shift = -8; shift <= 8; shift++) {
      const placed = Array.from({ length: width }, () => "");
      labelled.forEach((header, index) => {
        const col = index + shift;
        if (col >= 0 && col < width) placed[col] = header;
      });
      consider(placed);
    }
    if (labelled.length > width && width > 0) {
      for (let start = 0; start <= labelled.length - width; start++)
        consider(labelled.slice(start, start + width));
    }
    if (best) {
      const chosen = best.headers;
      const fitted = table.map((row) => {
        const next = row.slice(0, chosen.length);
        while (next.length < chosen.length) next.push("");
        return next;
      });
      return { headers: chosen, rows: fitted };
    }
    const detected = contentHeaders(table);
    if (mappingOk(detected, table)) {
      const fitted = table.map((row) => {
        const next = row.slice(0, detected.length);
        while (next.length < detected.length) next.push("");
        return next;
      });
      return { headers: detected, rows: fitted };
    }
    const sampleRow = table.find((row) => row.some(Boolean)) ?? [];
    throw new Error(
      `อ่านคอลัมน์ของตารางไม่ได้ — หัวตารางไม่ตรงกับข้อมูลในแถว\nหัวตาราง: ${labelled.map((header) => header || "(ว่าง)").join(" | ")}\nตัวอย่าง: ${sampleRow.map((cell) => cell || "(ว่าง)").join(" | ").slice(0, 400)}`,
    );
  };
  const repaired = repairColumns(headers, sourceRows);
  if (kind === "deposit") {
    const to = findCol(repaired.headers, (key) => key === "to");
    if (to >= 0) {
      for (const row of repaired.rows) {
        const compact = (row[to] ?? "").replace(/[ -]/g, "");
        if (isAccountNumber(compact)) row[to] = `to: ${compact}/`;
      }
    }
  }
  headers = repaired.headers;
  const source = repaired.rows;
  let rows = source;
  const h = headers.map((header) => header.replace(/\s+/g, "").toLowerCase());
  const accountPattern = /\/\s*\d[\d-]{5,}\s*$|\d[\d-]{5,}\s*\//;
  const day = filters.pageDepositDay(dateValues, headers, rows);
  type SkipReport = {
    otherDay: number;
    status: number;
    bonus: number;
    noAccount: number;
    byDay: { day: string; count: number }[];
    sample: string;
    sampleReason: string;
  };
  let skipReport: SkipReport | undefined;
  let filtered:
    | {
        depositFilter: {
          version: 1;
          day: string;
          included: number;
          excluded: number;
          otherDay: number;
          status: number;
          bonus: number;
          noAccount: number;
          byDay: { day: string; count: number }[];
          sample: string;
          sampleReason: string;
        };
      }
    | undefined;
  let floating: { total: number; count: number } | null = null;
  let crossDay: { total: number; count: number; items?: CrossDayItem[] } | null = null;
  let withdrawalDay = "";
  const ccpaySkipped = { total: 0, count: 0 };
  const bonusRow = (row: string[]) =>
    h.some(
      (name, index) =>
        /refer|username|type|รายละเอียด|ชื่อ|โปร/.test(name) && /bonus|โบนัส/i.test(row[index] ?? ""),
    );
  const filledStatus = (value: string) => clean(value).includes("เติมเงินแล้ว");
  const doneStatus = (value: string) => {
    const text = clean(value);
    return text.includes("เรียบร้อย") && !text.includes("ไม่เรียบร้อย");
  };
  const tally = (
    reasons: { otherDay: number; status: number; bonus: number; noAccount: number },
    samples: Partial<Record<"otherDay" | "status" | "bonus" | "noAccount", string[]>>,
    reason: "otherDay" | "status" | "bonus" | "noAccount",
    row: string[],
    rowDay: string,
    dayCounts: Map<string, number>,
  ) => {
    reasons[reason]++;
    dayCounts.set(rowDay, (dayCounts.get(rowDay) ?? 0) + 1);
    if (!samples[reason]) samples[reason] = row;
  };
  const finishSkip = (
    reasons: { otherDay: number; status: number; bonus: number; noAccount: number },
    samples: Partial<Record<"otherDay" | "status" | "bonus" | "noAccount", string[]>>,
    dayCounts: Map<string, number>,
  ): SkipReport => {
    const order = ["otherDay", "status", "bonus", "noAccount"] as const;
    const labels = {
      otherDay: "คนละวัน",
      status: kind === "deposit" ? "สถานะไม่ใช่เติมเงินแล้ว" : "สถานะไม่ใช่เรียบร้อย",
      bonus: "โบนัส",
      noAccount: "ไม่มีบัญชี/To ไม่ตรง",
    };
    let best: (typeof order)[number] = "otherDay";
    for (const item of order) if (reasons[item] > reasons[best]) best = item;
    const byDay = [...dayCounts.entries()]
      .map(([rowDay, count]) => ({ day: rowDay, count }))
      .sort((a, b) => b.count - a.count || a.day.localeCompare(b.day))
      .slice(0, 40);
    const sampleRow = reasons[best] ? (samples[best] ?? []) : [];
    return {
      ...reasons,
      byDay,
      sample: sampleRow.map((cell) => cell || "(ว่าง)").join(" | ").slice(0, 300),
      sampleReason: reasons[best] ? labels[best] : "",
    };
  };
  if (kind === "deposit") {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day))
      throw new Error("เลือกวันที่บนหน้ารายการเติมเงินแล้วกด GO ก่อนกดบุ๊กมาร์กฝาก");
    try {
      floating = filters.filterFloating({ headers, rows }, day);
    } catch {
      floating = null;
    }
    try {
      crossDay = filters.filterCrossDay({ headers, rows }, day);
    } catch {
      crossDay = null;
    }
    const xferCol = h.findIndex((header) => header.includes("เวลาโอน"));
    const fillCol = h.findIndex((header) => header.includes("เวลาเติม"));
    const statusCol = h.findIndex((header) => header.includes("สถานะ"));
    const toCol = h.findIndex((header) => header === "to");
    const reasons = { otherDay: 0, status: 0, bonus: 0, noAccount: 0 };
    const samples: Partial<Record<"otherDay" | "status" | "bonus" | "noAccount", string[]>> = {};
    const dayCounts = new Map<string, number>();
    const kept: string[][] = [];
    for (const row of rows) {
      const rowDay =
        (xferCol >= 0 ? stampDay(row[xferCol] ?? "") : "") ||
        (fillCol >= 0 ? stampDay(row[fillCol] ?? "") : "") ||
        "ไม่มีวัน";
      let reason: "otherDay" | "status" | "bonus" | "noAccount" | "" = "";
      if (bonusRow(row)) reason = "bonus";
      else if (statusCol >= 0 && !filledStatus(row[statusCol] ?? "")) reason = "status";
      else if (toCol >= 0 && !accountPattern.test(row[toCol] ?? "")) reason = "noAccount";
      else if (rowDay !== day) reason = "otherDay";
      if (!reason) {
        kept.push(row);
        continue;
      }
      tally(reasons, samples, reason, row, rowDay, dayCounts);
    }
    skipReport = finishSkip(reasons, samples, dayCounts);
    filtered = {
      depositFilter: {
        version: 1 as const,
        day,
        included: kept.length,
        excluded: rows.length - kept.length,
        ...skipReport,
      },
    };
    rows = kept;
  } else {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day))
      throw new Error(
        source.length ? "เลือกวันที่บนหน้ารายการถอนแล้วกด GO ก่อนกดบุ๊กมาร์กถอน" : "ไม่พบรายการถอน",
      );
    withdrawalDay = day;
    const dateCol = h.findIndex((header) => header === "datetime");
    const statusCol = h.findIndex((header) => header.includes("สถานะ"));
    const bankCol = h.findIndex((header) => header.includes("โอนจากธนาคาร"));
    const withdrawCol = h.findIndex((header) => header.includes("ยอดถอน"));
    const reasons = { otherDay: 0, status: 0, bonus: 0, noAccount: 0 };
    const samples: Partial<Record<"otherDay" | "status" | "bonus" | "noAccount", string[]>> = {};
    const dayCounts = new Map<string, number>();
    const kept: string[][] = [];
    for (const row of rows) {
      const rowDay = (dateCol >= 0 ? stampDay(row[dateCol] ?? "") : "") || "ไม่มีวัน";
      if (dateCol >= 0 && rowDay !== day) {
        tally(reasons, samples, "otherDay", row, rowDay, dayCounts);
        continue;
      }
      if (statusCol >= 0 && !doneStatus(row[statusCol] ?? "")) {
        tally(reasons, samples, "status", row, rowDay, dayCounts);
        continue;
      }
      const bankCell = bankCol >= 0 ? (row[bankCol] ?? "") : "";
      if (/cc2pay/i.test(bankCell)) {
        ccpaySkipped.total =
          Math.round((ccpaySkipped.total + money(row[withdrawCol] ?? "")) * 100) / 100;
        ccpaySkipped.count++;
        continue;
      }
      kept.push(row);
    }
    skipReport = finishSkip(reasons, samples, dayCounts);
    rows = kept;
  }
  /* Column repair identifies the ledger account even when a counterparty column contains account numbers. */
  const accountCol = h.findIndex((header) =>
    kind === "deposit" ? header === "to" : header.includes("โอนจากธนาคาร"),
  );
  const amountLabels =
    kind === "withdraw"
      ? ["ยอดถอน", "ยอดโอนได้", "ยอดเติม", "ยอดฝาก", "จำนวนเงิน", "ยอดเงิน", "Amount"]
      : ["ยอดเงิน", "ยอดเติม", "ยอดฝาก", "จำนวนเงิน", "Amount"];
  let amountCol = -1;
  for (const label of amountLabels) {
    amountCol = headers.findIndex((header) => header.includes(label));
    if (amountCol >= 0) break;
  }
  const withdrawOnly = kind === "withdraw" && !rows.length && ccpaySkipped.count > 0;
  if (
    !withdrawOnly &&
    (accountCol < 0 ||
      amountCol < 0 ||
      (kind === "withdraw" && !source.some((row) => accountPattern.test(row[accountCol] || ""))))
  )
    throw new Error(`หาคอลัมน์บัญชีหรือยอดเงินไม่เจอ หัวตาราง: ${headers.join(", ")}`);
  const grouped = new Map<string, [string, number, number]>();
  const withdrawCol = headers.findIndex((header) => header.includes("ยอดถอน"));
  const creditCut = { total: 0, count: 0 };
  for (const row of rows) {
    const cell = (row[accountCol] || "").trim();
    if (/cc2pay/i.test(cell)) continue;
    if (kind === "deposit" && !accountPattern.test(cell)) continue;
    if (kind === "withdraw" && !accountPattern.test(cell)) {
      const amount = money(row[withdrawCol >= 0 ? withdrawCol : amountCol] || "");
      if (amount) {
        creditCut.total = Math.round((creditCut.total + amount) * 100) / 100;
        creditCut.count++;
      }
      continue;
    }
    const amount = money(row[amountCol] || "");
    if (!cell || !amount) continue;
    const group = grouped.get(cell) ?? [cell, 0, 0];
    group[1] = Math.round((group[1] + amount) * 100) / 100;
    group[2]++;
    grouped.set(cell, group);
  }
  const summed = [...grouped.values()].map((group) => [
    group[0],
    String(group[1]),
    String(group[2]),
  ]);
  if ((crossDay?.items?.length ?? 0) > 200)
    throw new Error("รายการข้ามวันมากเกิน 200 — แบ่งช่วงแล้วกดใหม่");
  if (
    kind === "deposit" &&
    !summed.length &&
    !(floating && floating.count) &&
    !(crossDay && crossDay.count)
  )
    throw new Error(
      skipReport?.noAccount
        ? `ไม่มีรายการฝากให้บันทึก — อ่านเลขบัญชี To ไม่ได้ ${skipReport.noAccount} รายการ · ตัดโบนัส ${skipReport.bonus} รายการ`
        : "ไม่มีรายการฝากให้บันทึก",
    );
  if (kind === "withdraw" && !summed.length && !creditCut.count && !ccpaySkipped.count)
    throw new Error("ไม่มีรายการถอนให้บันทึก");
  const amountHeader = headers[amountCol] ?? (kind === "withdraw" ? "ยอดถอน" : "ยอดเงิน");
  const accountHeader = headers[accountCol] ?? (kind === "withdraw" ? "โอนจากธนาคาร" : "To");
  return JSON.parse(
    JSON.stringify({
      title: String(title || "").slice(0, 300),
      headers: [accountHeader, amountHeader, "n"],
      rows: summed,
      summed: true,
      capturedAt: Date.now(),
      ...(kind === "withdraw"
        ? {
            creditCut,
            withdrawalDay,
            ...(ccpaySkipped.count ? { ccpaySkipped } : {}),
            ...(skipReport ? { skipReport } : {}),
          }
        : {}),
      ...(filtered?.depositFilter ? { depositFilter: filtered.depositFilter } : {}),
      ...(floating ? { floating: { total: floating.total, count: floating.count } } : {}),
      ...(crossDay && crossDay.count ? { crossDay } : {}),
    }),
  ) as BoPayload;
}

function assertFresh(payload: PushPayload, now: number) {
  if (
    !Number.isSafeInteger(payload.capturedAt) ||
    payload.capturedAt > now + SKEW_MS ||
    now - payload.capturedAt > FRESH_MS
  ) {
    throw new Error("ข้อมูลหมดอายุ — กดบุ๊กมาร์กอีกครั้ง");
  }
}

function skipFrom(
  source:
    | {
        otherDay?: number | undefined;
        status?: number | undefined;
        bonus?: number | undefined;
        noAccount?: number | undefined;
        byDay?: { day: string; count: number }[] | undefined;
        sample?: string | undefined;
        sampleReason?: string | undefined;
      }
    | undefined,
): DirectPlan["skip"] {
  if (
    !source ||
    (source.otherDay == null &&
      source.status == null &&
      source.bonus == null &&
      source.noAccount == null)
  )
    return undefined;
  return {
    otherDay: source.otherDay ?? 0,
    status: source.status ?? 0,
    bonus: source.bonus ?? 0,
    noAccount: source.noAccount ?? 0,
    byDay: source.byDay ?? [],
    sample: source.sample ?? "",
    sampleReason: source.sampleReason ?? "",
  };
}

/** Match accounts and pick the day tab. Amounts stay positive; the sheet writer applies the withdrawal sign. */
export function planDirectImport(
  kind: BoKind,
  payload: PushPayload,
  accounts: MasterAccount[],
  now: number,
): DirectPlan {
  assertFresh(payload, now);
  const detected =
    payload.depositFilter && !payload.creditCut
      ? "deposit"
      : payload.creditCut && !payload.depositFilter
        ? "withdraw"
        : null;
  if (detected !== kind)
    throw new Error(kind === "deposit" ? "ข้อมูลนี้ไม่ใช่ยอดฝาก" : "ข้อมูลนี้ไม่ใช่ยอดถอน");
  const reportedSkip = payload.ccpaySkipped;
  let strippedCount = 0;
  let strippedTotal = 0;
  const keptRows =
    kind === "withdraw"
      ? payload.rows.filter((row) => {
          if (!row.some((cell) => /cc2pay/i.test(cell || ""))) return true;
          const count = Number(row[2]);
          strippedCount += Number.isFinite(count) && count > 0 ? count : 1;
          strippedTotal = Math.round((strippedTotal + Math.abs(toNum(row[1] ?? ""))) * 100) / 100;
          return false;
        })
      : payload.rows;
  const ccpaySkipped =
    kind === "withdraw"
      ? reportedSkip && reportedSkip.count > 0
        ? { count: reportedSkip.count, total: reportedSkip.total }
        : { count: strippedCount, total: strippedTotal }
      : { count: 0, total: 0 };
  let source = JSON.parse(JSON.stringify({ ...payload, rows: keptRows })) as BoPayload;
  if (kind === "deposit") {
    const day = source.depositFilter?.day ?? "";
    const filtered = filterDeposits(source, day);
    source = source.crossDay ? { ...filtered, crossDay: source.crossDay } : filtered;
  }
  const day =
    kind === "deposit" ? (source.depositFilter?.day ?? "") : (payload.withdrawalDay ?? "");
  const tab = tabForIso(day);
  if (!day || !isDailyTab(tab) || importDay(tab) !== day)
    throw new Error(
      kind === "deposit" ? "ไม่พบวันที่ยอดฝาก" : "รายการถอนต้องเป็นวันเดียว — เลือกวันแล้วกด GO",
    );
  const floatingOnly = kind === "deposit" && !source.rows.length && (source.floating?.count ?? 0) > 0;
  const agg = aggregate(source, accounts);
  const columnsOk = agg.cols.accCol >= 0 && agg.cols.amtCol >= 0;
  const items = source.crossDay?.items ?? [];
  if (!columnsOk && !items.length && !ccpaySkipped.count && !floatingOnly)
    throw new Error("หาคอลัมน์บัญชีหรือยอดเงินไม่เจอ");
  if (items.length > 200) throw new Error("รายการข้ามวันมากเกิน 200 — แบ่งช่วงแล้วกดใหม่");
  const crossDay =
    kind === "deposit"
      ? crossDayEntries(items, accounts).map((item) => ({
          xferDay: item.xferDay,
          amount: item.amount,
          name: item.name,
          ref: item.ref,
          ...(item.doneDay ? { doneDay: item.doneDay } : {}),
          ...(item.xferTime ? { xferTime: item.xferTime } : {}),
          ...(item.doneTime ? { doneTime: item.doneTime } : {}),
        }))
      : [];
  return {
    kind,
    day,
    tab,
    totals: columnsOk ? agg.totals.map(({ name, amount }) => ({ name, amount })) : [],
    transactions: columnsOk ? agg.totals.reduce((sum, row) => sum + row.count, 0) : 0,
    total: columnsOk
      ? Math.round(agg.totals.reduce((sum, row) => sum + row.amount, 0) * 100) / 100
      : 0,
    unmatched: columnsOk ? agg.unmatched : [],
    excluded:
      source.depositFilter?.excluded ??
      (payload.skipReport
        ? payload.skipReport.otherDay +
          payload.skipReport.status +
          payload.skipReport.bonus +
          payload.skipReport.noAccount
        : 0),
    ...(() => {
      const skip = skipFrom(source.depositFilter) ?? skipFrom(payload.skipReport);
      return skip ? { skip } : {};
    })(),
    columnsOk,
    ...(kind === "withdraw" && payload.creditCut ? { creditCut: payload.creditCut } : {}),
    ...(ccpaySkipped.count ? { ccpaySkipped } : {}),
    ...(kind === "deposit" && payload.floating ? { floating: payload.floating } : {}),
    crossDay,
  };
}

export function describeDirectImport(
  plan: DirectPlan,
  effect: {
    written: number;
    col: string;
    missingNames: string[];
    credit?: { replaced: boolean } | undefined;
    floating?: { replaced: boolean } | undefined;
    cross?: { added: number; skipped: number; missing: string[]; unresolved: string[] } | undefined;
  },
): PushResult {
  const label = plan.kind === "deposit" ? "ฝาก" : "ถอน";
  const wroteAccounts = effect.written > 0;
  const side = !!(effect.credit || effect.floating || effect.cross);
  const saved = wroteAccounts || side;
  const problems = [
    ...plan.unmatched.map((row) => `• ${row.cell} — ${fmtBaht(row.amount)} บาท`),
    ...effect.missingNames.map((name) => `• ${name} — ไม่พบในแท็บ`),
  ];
  const lines = [
    problems.length
      ? saved
        ? `บันทึก${label}บางส่วนแล้ว`
        : `ยังไม่บันทึก${label}`
      : wroteAccounts
        ? `บันทึก${label}แล้ว`
        : `ยังไม่ลงบัญชี`,
    `แท็บ ${plan.tab} · คอลัมน์ ${effect.col} · บันทึก ${effect.written} บัญชี · ${plan.transactions} รายการ · รวม ${fmtBaht(plan.total)} บาท`,
  ];
  if (plan.ccpaySkipped?.count)
    lines.push(
      `ข้าม CC2PAY ${plan.ccpaySkipped.count} รายการ รวม ${fmtBaht(plan.ccpaySkipped.total)} บาท (นำเข้าจาก CSV แล้ว จึงไม่เขียนลงบัญชี)`,
    );
  if (plan.skip && plan.excluded) {
    const parts = [
      plan.skip.otherDay ? `คนละวัน ${plan.skip.otherDay}` : "",
      plan.skip.status
        ? `สถานะไม่ใช่${plan.kind === "deposit" ? "เติมเงินแล้ว" : "เรียบร้อย"} ${plan.skip.status}`
        : "",
      plan.skip.bonus ? `โบนัส ${plan.skip.bonus}` : "",
      plan.skip.noAccount ? `ไม่มีบัญชี/To ไม่ตรง ${plan.skip.noAccount}` : "",
    ].filter(Boolean);
    lines.push(`ตัดออก ${plan.excluded} รายการ${parts.length ? ` (${parts.join(" · ")})` : ""}`);
    if (plan.skip.byDay.length)
      lines.push(
        `แยกตามวันในแถว: ${plan.skip.byDay.map((item) => `${item.day} ${item.count}`).join(", ")}`,
      );
    if (plan.skip.sample)
      lines.push(
        `ตัวอย่าง${plan.skip.sampleReason ? ` (${plan.skip.sampleReason})` : ""}: ${plan.skip.sample}`,
      );
  } else if (plan.excluded)
    lines.push(`ตัดออก ${plan.excluded} รายการ (ไม่ใช่วันนี้ ยังไม่เติมเงิน หรือโบนัส)`);
  if (effect.floating && plan.floating)
    lines.push(
      `ฝากลอย SOS ${plan.floating.count} รายการ ${fmtBaht(plan.floating.total)} บาท${effect.floating.replaced ? " (แทนที่ยอดเดิมของวันนี้ ไม่บวกซ้ำ)" : ""}`,
    );
  if (effect.credit && plan.creditCut)
    lines.push(
      `ตัดเครดิต ${plan.creditCut.count} รายการ ${fmtBaht(plan.creditCut.total)} บาท${effect.credit.replaced ? " (แทนที่ยอดเดิมของวันนี้ ไม่บวกซ้ำ)" : ""}`,
    );
  if (effect.cross) {
    const cross = effect.cross;
    lines.push(
      `คงค้างข้ามวัน ลงใหม่ ${cross.added} แถว${cross.skipped ? ` (มีแล้ว ${cross.skipped})` : ""}${cross.missing.length ? ` · แท็บ ${cross.missing.join(", ")} ยังไม่มี` : ""}${cross.unresolved.length ? ` · ยังไม่ลง ${cross.unresolved.join(", ")}` : ""}`,
    );
  }
  if (problems.length) {
    lines.push(`จับคู่บัญชีไม่ได้ ${problems.length} รายการ จึงไม่บันทึกยอดเหล่านี้:`);
    lines.push(...problems.slice(0, 15));
    if (problems.length > 15) lines.push(`• และอีก ${problems.length - 15} รายการ`);
  }
  const level: PushLevel = wroteAccounts
    ? problems.length
      ? "partial"
      : "ok"
    : problems.length && !side
      ? "error"
      : "partial";
  return { ok: level === "ok", level, message: lines.join("\n") };
}

type WingRowsOptions = { search: "applied"; page: "all" };
type WingTableApi = {
  columns: () => { header: () => { toArray: () => Element[] } };
  cells: (
    rows: null,
    column: number,
    options: WingRowsOptions,
  ) => { render: (type: "display") => { toArray: () => unknown[] } };
  rows?: (options: WingRowsOptions) => { data?: () => { toArray: () => unknown[] } };
};
type JQueryLike = {
  (node: Element): { DataTable?: (() => WingTableApi) | undefined };
  fn?: { dataTable?: { isDataTable?: ((node: Element) => boolean) | undefined } | undefined };
};

/** Read the visible WingClub grid. Self-contained so the bookmarklet can embed it. */
export function readWingClub(
  kind: "deposit" | "withdraw",
  doc: Document,
  win: { jQuery?: JQueryLike | undefined } | null,
) {
  const clean = (value: string) =>
    String(value ?? "")
      .replace(/[\u200B-\u200D\uFEFF\u2060]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  const headerLabel = (value: string) =>
    clean(value)
      .replace(/\s*:?\s*activate to sort[\s\S]*$/i, "")
      .replace(/[▲▼↑↓]+$/g, "")
      .replace(/[:：]\s*$/g, "")
      .trim();
  const keyOf = (value: string) => headerLabel(value).replace(/\s+/g, "").toLowerCase();
  const classText = (node: Element | null) => {
    if (!node) return "";
    const value = (node as HTMLElement).className;
    return typeof value === "string" ? value : "";
  };
  const hiddenNode = (node: Element) => {
    const element = node as HTMLElement;
    const cls = classText(node);
    return (
      !!element.hidden ||
      element.style?.display === "none" ||
      element.style?.visibility === "hidden" ||
      /(?:^|\s)(?:d-none|dtr-hidden|sr-only|visually-hidden)(?:\s|$)/.test(cls) ||
      node.tagName === "SCRIPT" ||
      node.tagName === "STYLE"
    );
  };
  const visibleText = (node: Node | null): string => {
    if (!node) return "";
    if (node.nodeType === 3) return node.textContent || "";
    if (node.nodeType !== 1 || hiddenNode(node as Element)) return "";
    let out = "";
    for (const child of node.childNodes) out += visibleText(child);
    return out;
  };
  const cellText = (node: Element | null) => {
    if (!node) return "";
    const walked = clean(visibleText(node));
    const html = node as HTMLElement;
    const rendered =
      typeof html.innerText === "string" && html.isConnected ? clean(html.innerText) : "";
    if (!rendered) return walked;
    if (walked && walked.length < rendered.length) return walked;
    return rendered;
  };
  const hasLayout = () => {
    if (!doc.body) return false;
    const probe = doc.createElement("div");
    doc.body.appendChild(probe);
    const laidOut = (probe as HTMLElement).offsetParent !== null;
    probe.remove();
    return laidOut;
  };
  const layout = hasLayout();
  const shown = (node: HTMLElement) => {
    for (let current: HTMLElement | null = node; current; current = current.parentElement) {
      if (hiddenNode(current)) return false;
    }
    if (!layout) return true;
    return node.offsetParent !== null;
  };
  const cloneTable = (table: HTMLElement) =>
    /dataTables_scrollHead|fixedHeader|dtfh-floatingparent|dtfc-fixed-left|dtfc-fixed-right/i.test(
      [classText(table), classText(table.parentElement), classText(table.parentElement?.parentElement ?? null)].join(
        " ",
      ),
    );
  const headerColumns = (table: HTMLTableElement) => {
    const labels: string[] = [];
    let max = 0;
    const head = table.tHead;
    const rows = head && head.rows.length ? [...head.rows] : [];
    const taken: boolean[][] = [];
    if (!rows.length) {
      const first = table.rows[0];
      if (!first || ![...first.cells].every((cell) => cell.tagName === "TH")) return [];
      return [...first.cells].map((cell) => headerLabel(cellText(cell)));
    }
    rows.forEach((tr, rowIndex) => {
      let col = 0;
      for (const cell of [...tr.cells]) {
        while (taken[rowIndex]?.[col]) col++;
        const colspan = cell.colSpan > 0 ? cell.colSpan : 1;
        const rowspan = cell.rowSpan > 0 ? cell.rowSpan : 1;
        const text = headerLabel(cellText(cell));
        for (let rr = 0; rr < rowspan; rr++) {
          const line = (taken[rowIndex + rr] ??= []);
          for (let cc = 0; cc < colspan; cc++) line[col + cc] = true;
        }
        if (colspan === 1 && text) labels[col] = text;
        max = Math.max(max, col + colspan);
        col += colspan;
      }
    });
    const out: string[] = [];
    for (let index = 0; index < max; index++) out.push(labels[index] || "");
    return out;
  };
  const bodyRows = (table: HTMLTableElement) => {
    const out: string[][] = [];
    for (const body of [...table.tBodies]) {
      for (const tr of [...body.rows]) {
        if (/(?:^|\s)(?:child|dtrg-group)(?:\s|$)/.test(classText(tr))) continue;
        const cells = [...tr.cells];
        if (!cells.length || (cells.length === 1 && (cells[0]?.colSpan ?? 1) > 1)) continue;
        const values: string[] = [];
        let col = 0;
        for (const cell of cells) {
          const span = cell.colSpan > 0 ? cell.colSpan : 1;
          values[col] = cellText(cell);
          for (let extra = 1; extra < span; extra++) values[col + extra] = "";
          col += span;
        }
        const dense = Array.from({ length: values.length }, (_, index) => values[index] || "");
        if (dense.some(Boolean)) out.push(dense);
      }
    }
    return out;
  };
  const required = (labels: string[]) => {
    const keys = labels.map((label) => keyOf(label));
    const has = (needle: string) => keys.some((key) => key.includes(needle));
    if (kind === "deposit") return keys.some((key) => key === "to") && has("เวลาเติม") && has("ยอดเงิน");
    return has("datetime") && has("ยอดถอน") && has("โอนจากธนาคาร");
  };
  const jq = win?.jQuery;
  const dataTable = (table: HTMLTableElement) => {
    if (!jq?.fn?.dataTable?.isDataTable?.(table)) return null;
    try {
      return jq(table).DataTable?.() ?? null;
    } catch {
      return null;
    }
  };
  const readDataTable = (api: WingTableApi, headers: string[]) => {
    /* Bulk selection avoids rescanning the table for every cell. */
    const options = { search: "applied", page: "all" } as const;
    const columns = headers.map((_, col) =>
      api.cells(null, col, options).render("display").toArray(),
    );
    const rowCount = columns[0]?.length ?? 0;
    if (columns.some((column) => column.length !== rowCount))
      throw new Error("จำนวนแถวในแต่ละคอลัมน์ไม่ตรงกัน");
    const template = doc.createElement("template");
    const text = (value: unknown) => {
      if (value && typeof value === "object" && "nodeType" in value)
        return clean(visibleText(value as Node));
      const raw = String(value ?? "");
      if (!/[<&]/.test(raw)) return clean(raw);
      template.innerHTML = raw;
      return clean(Array.from(template.content.childNodes, visibleText).join(" "));
    };
    const to = kind === "deposit" ? headers.findIndex((header) => keyOf(header) === "to") : -1;
    const records = to >= 0 ? api.rows?.(options).data?.().toArray() : undefined;
    return Array.from({ length: rowCount }, (_, row) => {
      const values = columns.map((column) => text(column[row]));
      const record = records?.length === rowCount ? records[row] : undefined;
      if (record && typeof record === "object" && "toaccount" in record) {
        const number = String(record.toaccount ?? "").trim().replace(/[ -]/g, "");
        if (/^\d{6,20}$/.test(number) && !/\/\s*\d[\d-]{5,}\s*$|\d[\d-]{5,}\s*\//.test(values[to] ?? "")) {
          const bank = "tobank" in record ? String(record.tobank ?? "").trim() : "";
          values[to] = `to:${bank} ${number}/`;
        }
      }
      return values;
    }).filter((row) => row.some(Boolean));
  };
  const visible = [...doc.querySelectorAll("table")]
    .filter((table) => shown(table) && !cloneTable(table))
    .map((table) => {
      let headers = headerColumns(table);
      const api = dataTable(table);
      if (api) {
        try {
          const fromApi = api.columns().header().toArray().map((node) => headerLabel(cellText(node)));
          if (fromApi.some(Boolean)) headers = fromApi;
        } catch {
          /* keep the thead labels */
        }
      }
      let bodyCount = 0;
      for (const body of [...table.tBodies]) bodyCount += body.rows.length;
      return { table, headers, api, bodyCount };
    });
  const rank = (left: (typeof visible)[number], right: (typeof visible)[number]) =>
    Number(!!right.api) - Number(!!left.api) || right.bodyCount - left.bodyCount;
  const matching = visible.filter((item) => required(item.headers)).sort(rank);
  const picked = matching[0] ?? visible.sort(rank)[0];
  if (!picked)
    return {
      headers: [] as string[],
      rows: [] as string[][],
      dateValues: [] as string[],
      problem: "ไม่พบตาราง — เปิดหน้ารายการแล้วกด GO",
    };
  const { headers } = picked;
  let rows: string[][];
  try {
    rows = picked.api ? readDataTable(picked.api, headers) : bodyRows(picked.table);
  } catch {
    return {
      headers,
      rows: [],
      dateValues: [],
      problem: "อ่านรายการทั้งหมดจากตาราง WingClub ไม่สำเร็จ — กด GO แล้วลองอีกครั้ง",
    };
  }
  const isDateValue = (value: string) =>
    /^\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?/.test(clean(value));
  const isoDay = (value: string) => {
    const match = clean(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!match) return "";
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (year < 2000 || year > 2200) return "";
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
      return "";
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  };
  const nextDay = (iso: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (!match) return "";
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + 1));
    return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}-${String(date.getUTCDate()).padStart(2, "0")}`;
  };
  const hint = (input: HTMLInputElement) => {
    let label = "";
    if (input.id && /^[A-Za-z][\w:-]*$/.test(input.id)) {
      const lab = doc.querySelector(`label[for="${input.id}"]`);
      if (lab) label = lab.textContent || "";
    }
    const prev = input.previousElementSibling;
    const prevText = prev && prev.tagName === "LABEL" ? prev.textContent || "" : "";
    return clean(
      [input.name, input.id, classText(input), input.placeholder, input.getAttribute("aria-label"), label, prevText].join(
        " ",
      ),
    ).toLowerCase();
  };
  const dated = [...doc.querySelectorAll("input")]
    .map((node) => node as HTMLInputElement)
    .filter((input) => isDateValue(input.value));
  const visibleDates = dated.filter((input) => shown(input));
  const pool = visibleDates.length ? visibleDates : dated;
  let from = "";
  if (pool.length === 1) from = clean(pool[0]?.value ?? "");
  else if (pool.length > 1) {
    let best: { a: HTMLInputElement; b: HTMLInputElement; rank: number } | null = null;
    for (let i = 0; i < pool.length; i++) {
      for (let j = i + 1; j < pool.length; j++) {
        const a = pool[i];
        const b = pool[j];
        if (!a || !b) continue;
        const seen = new Set<Element>();
        for (let node: Element | null = a; node; node = node.parentElement) seen.add(node);
        let lca: Element | null = null;
        for (let node: Element | null = b; node; node = node.parentElement) {
          if (seen.has(node)) {
            lca = node;
            break;
          }
        }
        if (!lca) continue;
        let size = 0;
        for (const input of pool) if (lca.contains(input)) size++;
        const left = isoDay(a.value);
        const right = isoDay(b.value);
        const exclusive = !!left && !!right && (nextDay(left) === right || nextDay(right) === left);
        const score = (exclusive ? 0 : 1) * 100000 + size * 100 + i;
        if (!best || score < best.rank) best = { a, b, rank: score };
      }
    }
    if (best) {
      const toRe = /(^|[^a-z])(to|end|until)([^a-z]|$)|ถึง|สิ้นสุด|date_to|dateto|enddate/;
      const fromRe = /(^|[^a-z])(from|start)([^a-z]|$)|จาก|เริ่ม|date_from|datefrom|startdate/;
      const aHint = hint(best.a);
      const bHint = hint(best.b);
      const aTo = toRe.test(aHint);
      const bTo = toRe.test(bHint);
      const aFrom = fromRe.test(aHint);
      const bFrom = fromRe.test(bHint);
      let chosen = best.a;
      if (aFrom && !bFrom) chosen = best.a;
      else if (bFrom && !aFrom) chosen = best.b;
      else if (aTo && !bTo) chosen = best.b;
      else if (bTo && !aTo) chosen = best.a;
      else {
        const aDay = isoDay(best.a.value);
        const bDay = isoDay(best.b.value);
        chosen = aDay && bDay && bDay < aDay ? best.b : best.a;
      }
      from = clean(chosen.value);
    }
  }
  return { headers, rows, dateValues: from ? [from] : [], problem: "" };
}

function bookmarkletBody(kind: BoKind, origin: string) {
  const setup = [
    `const directPageProblem=${directPageProblem.toString()}`,
    `const readWingClub=${readWingClub.toString()}`,
    `const buildCapturedPayload=${buildCapturedPayload.toString()}`,
    `const filters={pageDepositDay:${pageDepositDay.toString()},filterFloating:${filterFloating.toString()},filterCrossDay:${filterCrossDay.toString()}}`,
  ].join(";");
  return `(()=>{const ORIGIN=${JSON.stringify(origin)};const KIND=${JSON.stringify(kind)};const POPUP=${JSON.stringify(`${origin}/bo-push?kind=${kind}&nonce=`)};${setup};const show=(message,level)=>{const old=document.getElementById("tt-bo-direct");if(old)old.remove();const o=document.createElement("div");o.id="tt-bo-direct";o.style.cssText="position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;font-family:sans-serif";const box=document.createElement("div");box.style.cssText="background:#fff;color:#111;padding:18px 20px;border-radius:12px;width:min(460px,92vw);box-shadow:0 12px 40px rgba(0,0,0,.3)";const title=document.createElement("b");title.style.fontSize="18px";title.style.color=level==="ok"?"#067647":level==="partial"?"#92400e":"#b42318";title.textContent=level==="ok"?"บันทึกแล้ว":level==="partial"?"บันทึกไม่ครบ":level==="wait"?"กำลังบันทึก":"ทำไม่สำเร็จ";const p=document.createElement("p");p.style.cssText="margin:8px 0 0;font-size:14px;white-space:pre-wrap;line-height:1.45";p.textContent=String(message||"");const row=document.createElement("div");row.style.cssText="text-align:right;margin-top:12px";const btn=document.createElement("button");btn.type="button";btn.textContent="ปิด";btn.style.cssText="padding:6px 14px";btn.onclick=()=>o.remove();row.appendChild(btn);box.append(title,p,row);o.appendChild(box);(document.body||document.documentElement).appendChild(o)};const finish=()=>{window.__ttBoDirect=0};try{if(window.__ttBoDirect){show("กำลังบันทึกอยู่ รอผลจากครั้งที่กดไป","error");return}window.__ttBoDirect=1;const tx=e=>(e.innerText||e.textContent||"").trim();const read=readWingClub(KIND,document,window);if(read.problem){finish();show(read.problem,"error");return}const headers=read.headers;const sourceRows=read.rows;const active=[...document.querySelectorAll("button,a")].find(el=>{const text=tx(el).replace(/\\s+/g,"");if(text!=="รายการเติมเงิน"&&text!=="รายการถอน")return false;const cls=String(el.className||"");return /(^|\\s)active(\\s|$)/.test(cls)||el.getAttribute("aria-current")==="page"});const problem=directPageProblem(KIND,window.location.origin,headers,active?tx(active):"");if(problem){finish();show(problem,"error");return}let dateValues=read.dateValues.slice();if(!filters.pageDepositDay(dateValues,headers,sourceRows)){const guess=(sourceRows.flat().map(c=>String(c||"").trim()).find(v=>{const m=v.match(/^(\\d{4})-(\\d{2})-(\\d{2})/);return m&&Number(m[1])>=2000})||"").slice(0,10);const typed=window.prompt(KIND==="deposit"?"วันที่ยอดฝาก (YYYY-MM-DD)":"วันที่ยอดถอน (YYYY-MM-DD)",guess);if(typed==null){finish();return}const day=String(typed).trim().slice(0,10);if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(day)){finish();show("รูปแบบวันที่ไม่ถูกต้อง (YYYY-MM-DD)","error");return}dateValues=[day]}const pageTitle=(document.title+" "+(active?tx(active):"")).trim().slice(0,300);const payload=buildCapturedPayload(KIND,headers,sourceRows,pageTitle,dateValues,filters);payload.title=String(payload.title||"").slice(0,300);let nonce=(Math.random().toString(36).slice(2)+Math.random().toString(36).slice(2)+Date.now().toString(36)).replace(/[^a-z0-9]/g,"");nonce=nonce.slice(0,40);const popup=window.open(POPUP+nonce,"bo"+nonce,"popup,width=460,height=720");if(!popup){finish();show("เบราว์เซอร์บล็อกหน้าต่างตารางเทพ อนุญาตป๊อปอัปของหน้านี้แล้วกดบุ๊กมาร์กอีกครั้ง","error");return}try{popup.focus()}catch(e){}let sent=false,timer=0,watch=0,settled=false;const stop=(message,level)=>{if(settled)return;settled=true;finish();window.clearTimeout(timer);window.clearInterval(watch);window.removeEventListener("message",onMsg);if(message!=null)show(message,level||"error")};const send=()=>{if(sent||settled)return;sent=true;popup.postMessage({v:1,type:"bo-import",nonce:nonce,kind:KIND,payload:payload},ORIGIN)};const onMsg=e=>{if(settled||e.origin!==ORIGIN||e.source!==popup||!e.data||e.data.v!==1||e.data.nonce!==nonce)return;if(e.data.type==="bo-ready")send();if(e.data.type==="bo-result")stop(e.data.message||"",e.data.level==="ok"||e.data.level==="partial"?e.data.level:"error")};window.addEventListener("message",onMsg);timer=window.setTimeout(()=>stop("ยังไม่ได้เข้าสู่ระบบตารางเทพ หรือหน้าต่างถูกปิด\\nใส่รหัสในหน้าต่างตารางเทพ แล้วกดบุ๊กมาร์กอีกครั้ง","error"),300000);watch=window.setInterval(()=>{if(popup.closed)stop("หน้าต่างตารางเทพถูกปิด — กดบุ๊กมาร์กอีกครั้ง","error")},400);show(KIND==="deposit"?"กำลังบันทึกยอดฝากไปตารางเทพ\\nถ้าหน้าต่างถามรหัส ใส่รหัสแล้วกดบุ๊กมาร์กอีกครั้ง":"กำลังบันทึกยอดถอนไปตารางเทพ\\nถ้าหน้าต่างถามรหัส ใส่รหัสแล้วกดบุ๊กมาร์กอีกครั้ง","wait")}catch(e){finish();show(e&&e.message?e.message:"ผิดพลาด","error")}})()`;
}

/** Drag-target bookmarklet. Holds the site origin only — the session cookie stays on that origin. */
export function directBookmarklet(kind: BoKind, origin: string) {
  if (!/^https?:\/\/[A-Za-z0-9.-]+(?::\d+)?$/.test(origin)) return "javascript:void(0)";
  return `javascript:${bookmarkletBody(kind, origin).replace(/[\n\r]+/g, " ")}`;
}

export { WINGCLUB_ORIGIN };
