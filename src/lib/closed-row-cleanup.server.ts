import { timingSafeEqual } from "node:crypto";
import * as s from "./sheets.server";
import { dg, isDailyTab } from "./ledger";

const numeric = (value: unknown): number | null => {
  const v = String(value ?? "").trim();
  if (!v) return 0;
  if (!/^-?[\d,]+(?:\.\d+)?$/.test(v)) return null;
  const n = Number(v.replace(/,/g, "")); return Number.isFinite(n) ? n : null;
};
/** One-time, explicitly authenticated cleanup; preserves all formulas and the frozen registry balance. */
export async function cleanupClosedRows(request: Request) {
  const secret = process.env["CLOSED_ROW_CLEANUP_SECRET"];
  if (!secret) return new Response("Not found", { status: 404 });
  const actual = Buffer.from(request.headers.get("Authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return new Response("Unauthorized", { status: 401 });
  const input = await request.json() as { name?: unknown; number?: unknown; closedOn?: unknown };
  if (typeof input.name !== "string" || typeof input.number !== "string" || !/^\d{6,20}$/.test(input.number) || !input.name.endsWith(input.number) || typeof input.closedOn !== "string" || !isDailyTab(input.closedOn)) return new Response("Invalid account", { status: 400 });
  const { name, number, closedOn } = input as { name: string; number: string; closedOn: string };
  const dateKey = (t: string) => { const d = dg(t); return d.slice(4) + d.slice(2, 4) + d.slice(0, 2); };
  return s.serialize(async () => {
    const tabs = await s.listTabs(), registry = tabs.find((t) => t.title === "บัญชีปิดใช้งาน"), template = tabs.find((t) => t.title === "ต้นฉบับ");
    if (!registry || !template) throw new Error("Missing registry or template");
    const targets = [template, ...tabs.filter((t) => isDailyTab(t.title) && dateKey(t.title) >= dateKey(closedOn))];
    const ranges = [s.rng(registry.title, "A2:I1000"), ...targets.map((t) => s.rng(t.title, "U2:AG534"))];
    const grids = await s.batchGet(ranges, true);
    const matches = (grids[0] ?? []).filter((r) => String(r[2] ?? "") === number && r[4] === closedOn && !r[7] && !r[8]);
    if (matches.length !== 1 || numeric(matches[0]![3]) === null) throw new Error("Registry changed; no correction made");
    const frozen = numeric(matches[0]![3])!;
    const clear: { sheetId: number; row: number; col: number }[] = [];
    for (let i = 0; i < targets.length; i++) {
      const hits = (grids[i + 1] ?? []).flatMap((r, n) => r[0] === name ? [{ row: n + 2, values: r }] : []);
      if (hits.length > 1) throw new Error("Duplicate account rows; no correction made");
      const hit = hits[0]; if (!hit) continue;
      const row = hit.values, carry = numeric(row[2]);
      if (carry === null || (carry !== 0 && Math.abs(carry - frozen) > 0.005) || [3, 4, 5, 6, 7, 8, 9, 10].some((col) => numeric(row[col]) !== 0)) throw new Error("Account row has unexpected balance or movements; no correction made");
      const net = numeric(row[11]); if (net === null || Math.abs(net - carry) > 0.005) throw new Error("Account net differs from carry; no correction made");
      clear.push({ sheetId: targets[i]!.sheetId, row: hit.row, col: 20 });
      if (String(row[2] ?? "").trim()) clear.push({ sheetId: targets[i]!.sheetId, row: hit.row, col: 22 });
    }
    if (clear.length) await s.sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests: clear.map((x) => ({ updateCells: { range: { sheetId: x.sheetId, startRowIndex: x.row - 1, endRowIndex: x.row, startColumnIndex: x.col, endColumnIndex: x.col + 1 }, fields: "userEnteredValue" } })) }) });
    const check = await s.batchGet(ranges, true);
    if (check.slice(1).some((rows) => rows.some((r) => r[0] === name))) throw new Error("Correction could not be verified");
    const finalRegistry = (check[0] ?? []).filter((r) => String(r[2] ?? "") === number && r[4] === closedOn && !r[7] && !r[8]);
    if (finalRegistry.length !== 1 || numeric(finalRegistry[0]![3]) !== frozen) throw new Error("Registry verification failed");
    return Response.json({ ok: true, rows: clear.filter((x) => x.col === 20).length, frozen });
  });
}
