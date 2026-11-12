// Server-only Google Sheets access; financial data stays in the existing workbook.
import { googleSheetsHeaders } from "./google-auth.server";
import { checkedTransactionRow } from "./transaction-write";
export const SPREADSHEET_ID = "1ZmPRwVJA_G_XgIYHXZkO86mWIrjcsTNc0v2nX60qAKI";
const GATEWAY = "https://sheets.googleapis.com/v4";


// Short read cache: Google allows ~60 reads/min, so repeated page loads reuse recent reads.
// Writes invalidate before and after completion: a concurrent read may refill the cache
// while a write is in flight. Other instances still expire their own reads after the TTL.
const READ_TTL_MS = 60_000;
const cache = new Map<string, { at: number; data: Promise<unknown> }>();

async function rawFetch<T>(path: string, init?: RequestInit): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${GATEWAY}/spreadsheets/${SPREADSHEET_ID}${path}`, {
      ...init,
      headers: { ...(await googleSheetsHeaders()), ...(init?.headers ?? {}) },
    });
    // Quota (429) and transient 5xx: back off and retry (~3s, 6s, 12s, 15s, 15s) so bursts of slips don't drop rows.
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      const wait = Number(res.headers.get("retry-after")) * 1000 || 3000 * 2 ** attempt + Math.random() * 1000;
      await new Promise((r) => setTimeout(r, Math.min(wait, 15_000)));
      continue;
    }
    if (!res.ok) {
      const body = await res.text();
      console.error(`Sheets ${res.status}: ${body}`);
      if (res.status === 429) throw new Error("Google Sheets ถูกเรียกใช้ถี่เกินไป กรุณารอสักครู่แล้วลองใหม่");
      throw new Error(`Google Sheets error [${res.status}]: ${body.slice(0, 300)}`);
    }
    return res.json() as Promise<T>;
  }
}

export async function sheetsFetch<T = any>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  if (method !== "GET") {
    cache.clear();
    try {
      return await rawFetch<T>(path, init);
    } finally {
      // Even a failed response can follow a committed write. Never retain a read
      // started during the mutation, including reads of account closure metadata.
      cache.clear();
    }
  }
  const hit = cache.get(path);
  if (hit && Date.now() - hit.at < READ_TTL_MS) return hit.data as Promise<T>;
  const data = rawFetch<T>(path, init);
  cache.set(path, { at: Date.now(), data });
  data.catch(() => { if (cache.get(path)?.data === data) cache.delete(path); });
  return data;
}

const q = (tab: string) => `'${tab.replace(/'/g, "''")}'`;
export const rng = (tab: string, a1: string) => encodeURI(`${q(tab)}!${a1}`).replace(/#/g, "%23").replace(/\//g, "%2F");

export async function listTabs(): Promise<{ title: string; sheetId: number }[]> {
  const d = await sheetsFetch<any>(`?fields=sheets.properties(sheetId,title)`);
  return d.sheets.map((s: any) => s.properties);
}

/** `fresh` skips the read cache (needed for duplicate checks right before a write). */
export async function batchGet(ranges: string[], fresh = false, valueRenderOption?: "FORMATTED_VALUE" | "UNFORMATTED_VALUE" | "FORMULA"): Promise<string[][][]> {
  const qs = ranges.map((r) => `ranges=${r}`).join("&");
  const path = `/values:batchGet?${qs}${valueRenderOption ? `&valueRenderOption=${valueRenderOption}` : ""}`;
  const d = fresh ? await rawFetch<any>(path) : await sheetsFetch<any>(path);
  return (d.valueRanges ?? []).map((v: any) => v.values ?? []);
}

export async function ensureTab(title: string) {
  const tabs = await listTabs();
  if (tabs.some((t) => t.title === title)) return false;
  const tpl = tabs.find((t) => t.title === "ต้นฉบับ");
  if (!tpl) throw new Error("ไม่พบแท็บ ต้นฉบับ");
  // Validate the inherited helper columns before copying; install the new tab's
  // immutable date and local dropdown references in the same atomic batch.
  await (await import("./active-account-options.server")).prepareActiveOptions([tpl]);
  const newSheetId = (crypto.getRandomValues(new Uint32Array(1))[0]! % 2_000_000_000) + 1;
  const { activeOptionRequests } = await import("./active-account-options");
  await sheetsFetch(`:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({ requests: [
      { duplicateSheet: { sourceSheetId: tpl.sheetId, newSheetName: title, newSheetId, insertSheetIndex: tabs.length } },
      ...activeOptionRequests(newSheetId, title),
    ] }),
  });
  return true;
}

/** Write a daily-tab row A..L, skipping column J (filled by the row-2 ARRAYFORMULA; typing into it breaks the spill). */
export async function writeRow(tab: string, row: number, values: (string | number)[], allowed?: ReadonlySet<string>) {
  const names = allowed ?? new Set((await batchGet([rng(tab, "U2:U534")], true))[0]?.map((r) => String(r[0] ?? "").trim()).filter(Boolean));
  const checked = checkedTransactionRow(values, names);
  const t = `'${tab.replace(/'/g, "''")}'`;
  await sheetsFetch(`/values:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({
      valueInputOption: "USER_ENTERED",
      data: [
        { range: `${t}!A${row}:I${row}`, values: [checked.slice(0, 9)] },
        { range: `${t}!K${row}:L${row}`, values: [checked.slice(10, 12)] },
      ],
    }),
  });
}

// One write at a time per server instance: rows are picked by "last filled row + 1",
// so concurrent writers must not interleave between choosing and writing a row.
let chain: Promise<unknown> = Promise.resolve();
export function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
}

/**
 * Write into the first free row at/after `start`, then re-read to confirm our values survived.
 * Another instance writing the same row at the same moment makes the check fail and we move down a row.
 */
export async function claimRow(o: {
  tab: string; start: number; cols: string; used: (r: string[]) => boolean;
  write: (row: number) => Promise<unknown>; mine: (r: string[]) => boolean;
}) {
  let row = o.start;
  for (let tries = 0; tries < 8; tries++) {
    const [cur = []] = await batchGet([rng(o.tab, `${o.cols.replace(/#/g, String(row))}`)], true);
    if (o.used(cur[0] ?? [])) { row++; continue; }
    await o.write(row);
    await new Promise((r) => setTimeout(r, 700));
    const [chk = []] = await batchGet([rng(o.tab, `${o.cols.replace(/#/g, String(row))}`)], true);
    if (o.mine(chk[0] ?? [])) return row;
    row++;
  }
  throw new Error("บันทึกไม่สำเร็จ: มีการเขียนชีตพร้อมกันหลายรายการ กรุณาลองใหม่");
}

