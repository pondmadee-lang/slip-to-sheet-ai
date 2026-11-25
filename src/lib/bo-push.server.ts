// Popup import: same matched-only AD/AE replace and side writes as the home-page autosave.
// The caller is the unlocked same-origin page, so the session cookie never leaves this origin.
import { writeDepWd } from "./admin.server";
import { addCrossDayPending, loadState, writeFloatingImport } from "./ledger.server";
import * as sheets from "./sheets.server";
import {
  planDirectImport,
  describeDirectImport,
  type DirectPlan,
  type PushPayload,
  type PushResult,
} from "./bo-push";
import type { BoKind } from "./backoffice";

const FORBIDDEN_SPREADSHEET_ID = "1vkFysFAEvO9yx0plr0PFPZN6A0k6hs1iN3UU7_I7h5k";

export async function applyDirectPlan(
  plan: DirectPlan,
  io: {
    writeDepWd: (
      kind: BoKind,
      totals: { name: string; amount: number }[],
      tab: string,
      matchedOnly: boolean,
    ) => Promise<{ col: string; written: number; missing: string[] }>;
    writeFloating: (input: {
      tab: string;
      total: number;
      count: number;
      kind?: "floating" | "creditCut" | undefined;
    }) => Promise<{ replaced: boolean }>;
    addCrossDay: (input: {
      tab: string;
      author: string;
      items: DirectPlan["crossDay"];
    }) => Promise<{ added: number; skipped: number; missing: string[]; unresolved: string[] }>;
  },
): Promise<PushResult> {
  const totals = plan.columnsOk ? plan.totals : [];
  const writeCut =
    plan.kind === "withdraw" && !!plan.creditCut && (plan.creditCut.count > 0 || totals.length > 0);
  const writeFloat =
    plan.kind === "deposit" && !!plan.floating && (plan.floating.count > 0 || totals.length > 0);
  const items = plan.kind === "deposit" ? plan.crossDay : [];
  if (!totals.length && !writeCut && !writeFloat && !items.length) {
    if (plan.unmatched.length || plan.ccpaySkipped?.count)
      return describeDirectImport(plan, {
        written: 0,
        col: plan.kind === "deposit" ? "AD" : "AE",
        missingNames: [],
      });
    throw new Error(
      plan.kind === "deposit"
        ? "ไม่มีรายการฝากของวันนี้ให้บันทึก"
        : "ไม่มีรายการถอนของวันนี้ให้บันทึก",
    );
  }
  let written = 0;
  let col = plan.kind === "deposit" ? "AD" : "AE";
  let missingNames: string[] = [];
  if (totals.length) {
    const saved = await io.writeDepWd(plan.kind, totals, plan.tab, true);
    written = saved.written;
    col = saved.col;
    missingNames = saved.missing;
  }
  const credit =
    writeCut && plan.creditCut
      ? await io.writeFloating({
          tab: plan.tab,
          total: plan.creditCut.total,
          count: plan.creditCut.count,
          kind: "creditCut",
        })
      : undefined;
  const floating =
    writeFloat && plan.floating
      ? await io.writeFloating({
          tab: plan.tab,
          total: plan.floating.total,
          count: plan.floating.count,
        })
      : undefined;
  const cross = items.length
    ? await io.addCrossDay({ tab: plan.tab, author: "นำเข้าฝาก", items })
    : undefined;
  return describeDirectImport(plan, { written, col, missingNames, credit, floating, cross });
}

export async function pushDirectImport(
  kind: BoKind,
  payload: PushPayload,
  now = Date.now(),
): Promise<PushResult> {
  if (String(sheets.SPREADSHEET_ID) === FORBIDDEN_SPREADSHEET_ID)
    throw new Error("ชีตนี้ไม่ได้รับอนุญาตให้เขียน");
  const target = planDirectImport(kind, payload, [], now);
  const titles = (await sheets.listTabs()).map((tab) => tab.title);
  if (!titles.includes(target.tab))
    throw new Error(
      `ยังไม่มีแท็บ ${target.tab} ของวันที่ ${target.day} — สร้างแท็บนี้ก่อน แล้วกดบุ๊กมาร์กอีกครั้ง`,
    );
  const state = await loadState(target.tab);
  if (state.today !== target.tab || !state.hasToday)
    throw new Error(`ยังไม่มีแท็บ ${target.tab} ของวันที่ ${target.day}`);
  const plan = planDirectImport(kind, payload, state.accounts, now);
  return applyDirectPlan(plan, {
    writeDepWd,
    writeFloating: writeFloatingImport,
    addCrossDay: addCrossDayPending,
  });
}
