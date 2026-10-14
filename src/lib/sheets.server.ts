// Server-only Google Sheets access through the Lovable connector gateway.
export const SPREADSHEET_ID = "1ZmPRwVJA_G_XgIYHXZkO86mWIrjcsTNc0v2nX60qAKI";
const GATEWAY = "https://connector-gateway.lovable.dev/google_sheets/v4";

function headers() {
  const lk = process.env['LOVABLE_API_KEY'];
  const sk = process.env['GOOGLE_SHEETS_API_KEY'];
  if (!lk || !sk) throw new Error("ยังไม่ได้เชื่อมต่อ Google Sheets");
  return {
    Authorization: `Bearer ${lk}`,
    "X-Connection-Api-Key": sk,
    "Content-Type": "application/json",
  };
}

export async function sheetsFetch<T = any>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${GATEWAY}/spreadsheets/${SPREADSHEET_ID}${path}`, {
    ...init,
    headers: { ...headers(), ...(init?.headers ?? {}) },
  });
  if (!res.ok) {
    const body = await res.text();
    console.error(`Sheets ${res.status}: ${body}`);
    throw new Error(`Google Sheets error [${res.status}]: ${body.slice(0, 300)}`);
  }
  return res.json() as Promise<T>;
}

const q = (tab: string) => `'${tab.replace(/'/g, "''")}'`;
export const rng = (tab: string, a1: string) => encodeURI(`${q(tab)}!${a1}`).replace(/#/g, "%23");

export async function listTabs(): Promise<{ title: string; sheetId: number }[]> {
  const d = await sheetsFetch<any>(`?fields=sheets.properties(sheetId,title)`);
  return d.sheets.map((s: any) => s.properties);
}

export async function batchGet(ranges: string[]): Promise<string[][][]> {
  const qs = ranges.map((r) => `ranges=${r}`).join("&");
  const d = await sheetsFetch<any>(`/values:batchGet?${qs}`);
  return (d.valueRanges ?? []).map((v: any) => v.values ?? []);
}

export async function ensureTab(title: string) {
  const tabs = await listTabs();
  if (tabs.some((t) => t.title === title)) return false;
  const tpl = tabs.find((t) => t.title === "ต้นฉบับ");
  if (!tpl) throw new Error("ไม่พบแท็บ ต้นฉบับ");
  await sheetsFetch(`:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({
      requests: [{ duplicateSheet: { sourceSheetId: tpl.sheetId, newSheetName: title, insertSheetIndex: tabs.length } }],
    }),
  });
  return true;
}

export async function writeRow(tab: string, row: number, values: (string | number)[]) {
  await sheetsFetch(`/values/${rng(tab, `A${row}:L${row}`)}?valueInputOption=USER_ENTERED`, {
    method: "PUT",
    body: JSON.stringify({ values: [values] }),
  });
}
