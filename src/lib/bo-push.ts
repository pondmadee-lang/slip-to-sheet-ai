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
 * Self-contained. The chosen day is the from-date of the page's datetime range
 * (day 00:00 through the next day 00:00, or any from/to pair). With no range,
 * a table that sits on one day supplies that day. Mixed days do not throw.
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
  for (const value of values) {
    const day = stampDay(value);
    if (day) return day;
  }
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
  const source = sourceRows.map((row) => row.map((cell) => cell ?? ""));
  let rows = source;
  const h = headers.map((header) => header.replace(/\s+/g, "").toLowerCase());
  const accountPattern = /\/\s*\d[\d-]{5,}\s*$|\d[\d-]{5,}\s*\//;
  const day = filters.pageDepositDay(dateValues, headers, rows);
  let filtered:
    { depositFilter: { version: 1; day: string; included: number; excluded: number } } | undefined;
  let floating: { total: number; count: number } | null = null;
  let crossDay: { total: number; count: number; items?: CrossDayItem[] } | null = null;
  let withdrawalDay = "";
  const ccpaySkipped = { total: 0, count: 0 };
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
    const kept = rows.filter((row) => {
      if (row.some((cell) => /bonus|โบนัส/i.test(cell || ""))) return false;
      if (statusCol >= 0 && (row[statusCol] || "").trim() !== "เติมเงินแล้ว") return false;
      if (toCol >= 0 && !accountPattern.test(row[toCol] || "")) return false;
      const rowDay =
        (xferCol >= 0 ? stampDay(row[xferCol] || "") : "") ||
        (fillCol >= 0 ? stampDay(row[fillCol] || "") : "");
      return rowDay === day;
    });
    filtered = {
      depositFilter: {
        version: 1 as const,
        day,
        included: kept.length,
        excluded: rows.length - kept.length,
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
    const kept: string[][] = [];
    for (const row of rows) {
      if (dateCol >= 0 && stampDay(row[dateCol] || "") !== day) continue;
      if (statusCol >= 0 && (row[statusCol] || "").trim() !== "เรียบร้อย") continue;
      const bankCell = bankCol >= 0 ? row[bankCol] || "" : "";
      if (/cc2pay/i.test(bankCell)) {
        ccpaySkipped.total =
          Math.round((ccpaySkipped.total + money(row[withdrawCol] || "")) * 100) / 100;
        ccpaySkipped.count++;
        continue;
      }
      kept.push(row);
    }
    rows = kept;
  }
  const sample = source.slice(0, 50);
  const hits = headers.map(
    (_, index) => sample.filter((row) => accountPattern.test(row[index] || "")).length,
  );
  const accountCol = hits.indexOf(Math.max(...hits, 0));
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
  if ((!hits[accountCol] || amountCol < 0) && !withdrawOnly)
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
    throw new Error("ไม่มีรายการฝากให้บันทึก");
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
        ? { creditCut, withdrawalDay, ...(ccpaySkipped.count ? { ccpaySkipped } : {}) }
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
  const agg = aggregate(source, accounts);
  const columnsOk = agg.cols.accCol >= 0 && agg.cols.amtCol >= 0;
  const items = source.crossDay?.items ?? [];
  if (!columnsOk && !items.length && !ccpaySkipped.count)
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
    excluded: source.depositFilter?.excluded ?? 0,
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
  const saved = effect.written > 0 || !!effect.credit || !!effect.floating || !!effect.cross;
  const problems = [
    ...plan.unmatched.map((row) => `• ${row.cell} — ${fmtBaht(row.amount)} บาท`),
    ...effect.missingNames.map((name) => `• ${name} — ไม่พบในแท็บ`),
  ];
  const skippedOnly = !problems.length && !saved && !!plan.ccpaySkipped?.count;
  const lines = [
    problems.length
      ? saved
        ? `บันทึก${label}บางส่วนแล้ว`
        : `ยังไม่บันทึก${label}`
      : skippedOnly
        ? `ไม่มี${label}ลงบัญชี`
        : `บันทึก${label}แล้ว`,
    `แท็บ ${plan.tab} · คอลัมน์ ${effect.col} · บันทึก ${effect.written} บัญชี · ${plan.transactions} รายการ · รวม ${fmtBaht(plan.total)} บาท`,
  ];
  if (plan.ccpaySkipped?.count)
    lines.push(
      `ข้าม CC2PAY ${plan.ccpaySkipped.count} รายการ รวม ${fmtBaht(plan.ccpaySkipped.total)} บาท (นำเข้าจาก CSV แล้ว จึงไม่เขียนลงบัญชี)`,
    );
  if (plan.excluded)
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
  const level: PushLevel = problems.length ? (saved ? "partial" : "error") : "ok";
  return { ok: level === "ok", level, message: lines.join("\n") };
}

function bookmarkletBody(kind: BoKind, origin: string) {
  const setup = [
    `const directPageProblem=${directPageProblem.toString()}`,
    `const buildCapturedPayload=${buildCapturedPayload.toString()}`,
    `const filters={pageDepositDay:${pageDepositDay.toString()},filterFloating:${filterFloating.toString()},filterCrossDay:${filterCrossDay.toString()}}`,
  ].join(";");
  return `(()=>{const ORIGIN=${JSON.stringify(origin)};const KIND=${JSON.stringify(kind)};const POPUP=${JSON.stringify(`${origin}/bo-push?kind=${kind}&nonce=`)};${setup};const show=(message,level)=>{const old=document.getElementById("tt-bo-direct");if(old)old.remove();const o=document.createElement("div");o.id="tt-bo-direct";o.style.cssText="position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;font-family:sans-serif";const box=document.createElement("div");box.style.cssText="background:#fff;color:#111;padding:18px 20px;border-radius:12px;width:min(460px,92vw);box-shadow:0 12px 40px rgba(0,0,0,.3)";const title=document.createElement("b");title.style.fontSize="18px";title.style.color=level==="ok"?"#067647":level==="partial"?"#92400e":"#b42318";title.textContent=level==="ok"?"บันทึกแล้ว":level==="partial"?"บันทึกไม่ครบ":level==="wait"?"กำลังบันทึก":"ทำไม่สำเร็จ";const p=document.createElement("p");p.style.cssText="margin:8px 0 0;font-size:14px;white-space:pre-wrap;line-height:1.45";p.textContent=String(message||"");const row=document.createElement("div");row.style.cssText="text-align:right;margin-top:12px";const btn=document.createElement("button");btn.type="button";btn.textContent="ปิด";btn.style.cssText="padding:6px 14px";btn.onclick=()=>o.remove();row.appendChild(btn);box.append(title,p,row);o.appendChild(box);(document.body||document.documentElement).appendChild(o)};const finish=()=>{window.__ttBoDirect=0};try{if(window.__ttBoDirect){show("กำลังบันทึกอยู่ รอผลจากครั้งที่กดไป","error");return}window.__ttBoDirect=1;const tx=e=>(e.innerText||e.textContent||"").trim();const table=[...document.querySelectorAll("table")].sort((a,b)=>b.rows.length-a.rows.length)[0];if(!table){finish();show("ไม่พบตาราง — เปิดหน้ารายการแล้วกด GO","error");return}const headers=[...table.querySelectorAll("thead th")].map(tx);const active=[...document.querySelectorAll("button,a")].find(el=>{const text=tx(el).replace(/\\s+/g,"");if(text!=="รายการเติมเงิน"&&text!=="รายการถอน")return false;const cls=String(el.className||"");return /(^|\\s)active(\\s|$)/.test(cls)||el.getAttribute("aria-current")==="page"});const problem=directPageProblem(KIND,window.location.origin,headers,active?tx(active):"");if(problem){finish();show(problem,"error");return}let sourceRows;const $=window.jQuery;if($&&$.fn.dataTable&&$.fn.dataTable.isDataTable(table)){sourceRows=$(table).DataTable().rows({search:"applied"}).nodes().toArray().map(r=>[...r.cells].map(tx))}else{sourceRows=[...table.querySelectorAll("tbody tr")].map(r=>[...r.cells].map(tx))}let dateValues=[...document.querySelectorAll("input")].map(e=>(e.value||"").trim()).filter(v=>/^\\d{4}-\\d{2}-\\d{2}(?:[ T]\\d{2}:\\d{2})?/.test(v));if(!filters.pageDepositDay(dateValues,headers,sourceRows)){const guess=(sourceRows.flat().map(c=>String(c||"").trim()).find(v=>{const m=v.match(/^(\\d{4})-(\\d{2})-(\\d{2})/);return m&&Number(m[1])>=2000})||"").slice(0,10);const typed=window.prompt(KIND==="deposit"?"วันที่ยอดฝาก (YYYY-MM-DD)":"วันที่ยอดถอน (YYYY-MM-DD)",guess);if(typed==null){finish();return}const day=String(typed).trim().slice(0,10);if(!/^\\d{4}-\\d{2}-\\d{2}$/.test(day)){finish();show("รูปแบบวันที่ไม่ถูกต้อง (YYYY-MM-DD)","error");return}dateValues=[day]}const pageTitle=(document.title+" "+(active?tx(active):"")).trim().slice(0,300);const payload=buildCapturedPayload(KIND,headers,sourceRows,pageTitle,dateValues,filters);payload.title=String(payload.title||"").slice(0,300);let nonce=(Math.random().toString(36).slice(2)+Math.random().toString(36).slice(2)+Date.now().toString(36)).replace(/[^a-z0-9]/g,"");nonce=nonce.slice(0,40);const popup=window.open(POPUP+nonce,"bo"+nonce,"popup,width=460,height=720");if(!popup){finish();show("เบราว์เซอร์บล็อกหน้าต่างตารางเทพ อนุญาตป๊อปอัปของหน้านี้แล้วกดบุ๊กมาร์กอีกครั้ง","error");return}try{popup.focus()}catch(e){}let sent=false,timer=0,watch=0,settled=false;const stop=(message,level)=>{if(settled)return;settled=true;finish();window.clearTimeout(timer);window.clearInterval(watch);window.removeEventListener("message",onMsg);if(message!=null)show(message,level||"error")};const send=()=>{if(sent||settled)return;sent=true;popup.postMessage({v:1,type:"bo-import",nonce:nonce,kind:KIND,payload:payload},ORIGIN)};const onMsg=e=>{if(settled||e.origin!==ORIGIN||e.source!==popup||!e.data||e.data.v!==1||e.data.nonce!==nonce)return;if(e.data.type==="bo-ready")send();if(e.data.type==="bo-result")stop(e.data.message||"",e.data.level==="ok"||e.data.level==="partial"?e.data.level:"error")};window.addEventListener("message",onMsg);timer=window.setTimeout(()=>stop("ยังไม่ได้เข้าสู่ระบบตารางเทพ หรือหน้าต่างถูกปิด\\nใส่รหัสในหน้าต่างตารางเทพ แล้วกดบุ๊กมาร์กอีกครั้ง","error"),300000);watch=window.setInterval(()=>{if(popup.closed)stop("หน้าต่างตารางเทพถูกปิด — กดบุ๊กมาร์กอีกครั้ง","error")},400);show(KIND==="deposit"?"กำลังบันทึกยอดฝากไปตารางเทพ\\nถ้าหน้าต่างถามรหัส ใส่รหัสแล้วกดบุ๊กมาร์กอีกครั้ง":"กำลังบันทึกยอดถอนไปตารางเทพ\\nถ้าหน้าต่างถามรหัส ใส่รหัสแล้วกดบุ๊กมาร์กอีกครั้ง","wait")}catch(e){finish();show(e&&e.message?e.message:"ผิดพลาด","error")}})()`;
}

/** Drag-target bookmarklet. Holds the site origin only — the session cookie stays on that origin. */
export function directBookmarklet(kind: BoKind, origin: string) {
  if (!/^https?:\/\/[A-Za-z0-9.-]+(?::\d+)?$/.test(origin)) return "javascript:void(0)";
  return `javascript:${bookmarkletBody(kind, origin).replace(/[\n\r]+/g, " ")}`;
}

export { WINGCLUB_ORIGIN };
