import { timingSafeEqual } from "node:crypto";
import * as s from "./sheets.server";
import { dg, isDailyTab, toNum } from "./ledger";

/** One-off correction for the explicitly identified account; no balance cells are modified. */
export async function correctSomrak(request: Request) {
  const secret = process.env["SOMRAK_CORRECTION_SECRET"];
  if (!secret) return new Response("Not found", { status: 404 });
  const actual = Buffer.from(request.headers.get("Authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return new Response("Unauthorized", { status: 401 });
  const input = await request.json() as { name?: unknown; number?: unknown };
  if (typeof input.name !== "string" || !input.name.trim() || typeof input.number !== "string" || !/^\d{6,20}$/.test(input.number) || !input.name.endsWith(input.number)) return new Response("Invalid account", { status: 400 });
  const name = input.name, number = input.number;
  return s.serialize(async () => {
    const tabs = await s.listTabs();
    const registry = tabs.find((t) => t.title === "บัญชีปิดใช้งาน");
    const template = tabs.find((t) => t.title === "ต้นฉบับ");
    if (!registry || !template) throw new Error("Missing registry or template");
    const dateKey = (t: string) => { const d = dg(t); return d.slice(4) + d.slice(2, 4) + d.slice(0, 2); };
    const daily = tabs.filter((t) => isDailyTab(t.title) && dateKey(t.title) >= "691102");
    const targets = [template, ...daily];
    const ranges = [s.rng(registry.title, "A2:I1000"), ...targets.map((t) => s.rng(t.title, "U2:AG534"))];
    const grids = await s.batchGet(ranges, true);
    const matches = (grids[0] ?? []).flatMap((r, i) => String(r[2] ?? "") === number && r[4] === "02/11/69" ? [{ row: i + 2, values: r }] : []);
    if (matches.length !== 1 || matches[0]!.values[7] !== "05/11/69" || matches[0]!.values[8] !== name) throw new Error("Registry changed; no correction made");
    const clear: { sheetId: number; row: number; from: number; to: number }[] = [{ sheetId: registry.sheetId, row: matches[0]!.row, from: 7, to: 9 }];
    for (let i = 0; i < targets.length; i++) {
      const hits = (grids[i + 1] ?? []).flatMap((r, n) => r[0] === name ? [{ row: n + 2, values: r }] : []);
      if (hits.length > 1) throw new Error("Duplicate account rows; no correction made");
      if (hits[0]) {
        const row = hits[0];
        if (i > 0 && [2, 4, 9, 10, 12].some((col) => { const v = String(row.values[col] ?? "").trim(); return v !== "" && (!/^-?[\d,]+(?:\.\d+)?$/.test(v) || toNum(v) !== 0); })) throw new Error("Active row has manual balance or movement; no correction made");
        clear.push({ sheetId: targets[i]!.sheetId, row: row.row, from: 20, to: 21 });
      }
    }
    await s.sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests: clear.map((r) => ({ updateCells: { range: { sheetId: r.sheetId, startRowIndex: r.row - 1, endRowIndex: r.row, startColumnIndex: r.from, endColumnIndex: r.to }, fields: "userEnteredValue" } })) }) });
    const check = await s.batchGet(ranges, true);
    const registryRow = check[0]?.[matches[0]!.row - 2];
    if (registryRow?.[7] || registryRow?.[8] || check.slice(1).some((rows) => rows.some((r) => r[0] === name))) throw new Error("Correction could not be verified");
    return Response.json({ ok: true, activeRowsCleared: clear.length - 1, closedOn: "02/11/69" });
  });
}
