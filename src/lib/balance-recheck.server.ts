import { timingSafeEqual } from "node:crypto";
import { closingReport, logBalanceEvidence, readBalanceEvidence } from "./closing.server";
import { readOpenAIBalanceImage } from "./balance-openai.server";
import { downloadAsDataUrl } from "./telegram.server";
import { matchBalanceAccount } from "./ledger";
import { selectBalanceRechecks } from "./balance-recheck";

// Fixed window: Nov 4 in Bangkok. A separate secret enables only this one-off job.
export async function handleBalanceRecheck(request: Request) {
  const secret = process.env["BALANCE_RECHECK_SECRET"], chat = process.env["BALANCE_TELEGRAM_CHAT_ID"];
  if (!secret || !chat) return new Response("Not found", { status: 404 });
  const actual = Buffer.from(request.headers.get("Authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return new Response("Unauthorized", { status: 401 });
  const all = selectBalanceRechecks(await readBalanceEvidence(true), new Date("2026-11-03T17:00:00Z"), new Date("2026-11-04T17:00:00Z"), chat);
  const pending = all.filter((e) => !e.note.startsWith("Terra recheck:"));
  let checked = 0, matched = 0, unreadable = 0;
  for (const item of pending.slice(0, 3)) {
    const report = await closingReport(item.day);
    if (!report.tabs.includes(report.tab)) throw new Error("Missing daily sheet");
    const accounts = report.rows.map((r) => ({ name: r.values[0] ?? "", bank: r.values[1] ?? "", number: r.values[0]?.match(/(\d{6,20})\s*$/)?.[1] ?? "" }));
    // Never infer the bank from the old OCR result; captions were not retained.
    const result = await readOpenAIBalanceImage(await downloadAsDataUrl(item.file, "balance"));
    const account = matchBalanceAccount(result.bank, result.account, accounts);
    const ok = result.is_balance && result.certain && result.balance !== null && !!account;
    await logBalanceEvidence({ ...item, account: ok ? account!.name : "", bank: result.bank ?? "", printed: result.account ?? "", balance: result.balance, state: ok ? "read" : "unreadable", note: ok ? "Terra recheck: matched" : "Terra recheck: ต้องตรวจธนาคารหรือบัญชี" });
    checked++; if (ok) matched++; else unreadable++;
  }
  return Response.json({ checked, matched, unreadable, remaining: Math.max(0, pending.length - checked) });
}
