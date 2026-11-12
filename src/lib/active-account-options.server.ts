import * as s from "./sheets.server";
import { activeOptionRequests, specialAccountFormula } from "./active-account-options";
import { readClosedAccounts } from "./closed-accounts";

/** No balances or previous days are changed. Call within the caller's existing queue. */
export async function prepareActiveOptions(tabs: { title: string; sheetId: number }[]) {
  const all = await s.listTabs();
  if (!all.some((t) => t.title === "บัญชีปิดใช้งาน")) throw new Error("ไม่พบทะเบียนบัญชีปิด");
  const metadata = await s.sheetsFetch<{ properties: { timeZone: string } }>(
    "?fields=properties(timeZone)",
  );
  if (metadata.properties.timeZone !== "Asia/Bangkok")
    throw new Error("กรุณาตรวจเขตเวลาชีตก่อนปรับตัวเลือกบัญชี");
  const rows = await s.batchGet(
    [s.rng("บัญชีปิดใช้งาน", "A2:I1000"), ...tabs.map((t) => s.rng(t.title, "AJ2:AK534"))],
    true,
    "FORMULA",
  );
  readClosedAccounts(rows[0] ?? []);
  for (const [i, t] of tabs.entries()) {
    const grid = rows[i + 1] ?? [];
    const aj = String(grid[0]?.[0] ?? ""),
      ak = String(grid[0]?.[1] ?? "");
    const oldAj = '={"ฝากลอย";"ตัดเครดิต";FILTER(U2:U534,U2:U534<>"")}';
    if (aj && aj !== oldAj && aj !== specialAccountFormula)
      throw new Error(`AJ มีข้อมูลอื่นใน ${t.title}`);
    // A recognized spill owns its output cells. Otherwise this column must be empty.
    const expected = (activeOptionRequests(t.sheetId, t.title)[1] as any).repeatCell.cell
      .userEnteredValue.formulaValue;
    if (ak && ak !== expected) throw new Error(`AK มีข้อมูลอื่นใน ${t.title}`);
    if (!ak && grid.some((r) => String(r[1] ?? "").trim()))
      throw new Error(`AK มีข้อมูลอื่นใน ${t.title}`);
    if (!aj && grid.some((r) => String(r[0] ?? "").trim()))
      throw new Error(`AJ มีข้อมูลอื่นใน ${t.title}`);
  }
  return tabs.flatMap((t) => activeOptionRequests(t.sheetId, t.title));
}
export async function installActiveOptions(tabs: { title: string; sheetId: number }[]) {
  if (!tabs.length) return;
  const requests = await prepareActiveOptions(tabs);
  await s.sheetsFetch(":batchUpdate", { method: "POST", body: JSON.stringify({ requests }) });
  const check = await s.batchGet(
    tabs.map((t) => s.rng(t.title, "AJ2:AK2")),
    true,
    "FORMULA",
  );
  for (const [i, t] of tabs.entries()) {
    const expected = activeOptionRequests(t.sheetId, t.title)[1] as any;
    if (
      check[i]?.[0]?.[0] !== specialAccountFormula ||
      check[i]?.[0]?.[1] !== expected.repeatCell.cell.userEnteredValue.formulaValue
    )
      throw new Error("ตรวจสูตรตัวเลือกบัญชีหลังบันทึกไม่สำเร็จ กรุณารีเฟรชก่อนลองใหม่");
  }
}
