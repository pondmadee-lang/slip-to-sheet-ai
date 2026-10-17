// Pure parsing of rows copied from the back-office site (bookmarklet) into per-account deposit/withdraw totals.
import { normalizeBank, toNum, type MasterAccount } from "./ledger";

export type BoPayload = { title: string; headers: string[]; rows: string[][]; summed?: boolean; depositFilterVersion?: number };
export type BoKind = "deposit" | "withdraw";

// Withdraw page: "BANK/ชื่อ/เลข"; deposit page: "to:bank เลข/ชื่อ"
const ACC_RE = /\/\s*(\d[\d-]{5,})\s*$|(\d[\d-]{5,})\s*\//;

/** Pick the column holding our bank account ("BANK/ชื่อ/เลข") and the amount column. */
export function detectColumns(p: BoPayload) {
  const h = p.headers.map((x) => x.trim());
  const accountPattern = /\/\s*(\d[\d-]{5,})\s*$|(\d[\d-]{5,})\s*\//;
  const accHits = h.map((_, i) => p.rows.filter((r) => accountPattern.test(r[i] ?? "")).length);
  const named = h.findIndex((x) => /^to$/i.test(x) || x === "โอนจากธนาคาร");
  const detected = accHits.indexOf(Math.max(...accHits, 0));
  const accCol = named >= 0 && accHits[named] ? named : accHits[detected] ? detected : named;
  const pref = ["ยอดโอนได้", "ยอดเงิน", "ยอดเติม", "ยอดฝาก", "จำนวนเงิน", "ยอดถอน", "Amount"];
  let amtCol = -1;
  for (const k of pref) { amtCol = h.findIndex((x) => x.includes(k)); if (amtCol >= 0) break; }
  return { accCol, amtCol };
}

export function guessKind(title: string): BoKind {
  return /ถอน|withdraw/i.test(title) ? "withdraw" : "deposit";
}

/** Self-contained so the bookmarklet runs exactly the same filtering before summing. */
export function includeRow(p: BoPayload, row: string[], kind: BoKind): boolean {
  if (kind !== "deposit" || p.summed) return true;
  const headers = p.headers.map((h) => h.trim());
  const detail = headers.findIndex((h) => h === "รายละเอียด" || /^(detail|description)$/i.test(h));
  if (detail >= 0 && /bonus|โบนัส/i.test(row[detail] ?? "")) return false;
  const status = headers.findIndex((h) => h === "สถานะ" || /^status$/i.test(h));
  if (status < 0) return true;
  // Normalize decorated completed labels, but never accept an unknown or unfinished status.
  const value = (row[status] ?? "").normalize("NFC").replace(/\s|[\u200B-\u200D\uFEFF]/g, "").replace(/เเ/g, "แ").toLowerCase();
  if (!value) return false;
  return value.includes("เติมเงินแล้ว") && !/ยังไม่|ไม่|ยกเลิก|รอ|cancel|pending|wait|fail|reject|sos|โบนัส|bonus/.test(value);
}

export function validateDepositSummary(p: BoPayload, kind: BoKind) {
  if (kind === "deposit" && p.summed && p.depositFilterVersion !== 1) {
    throw new Error("ข้อมูลฝากจากบุ๊กมาร์กเก่ายังไม่ได้กรองโบนัส — เปลี่ยนบุ๊กมาร์กเป็นโค้ดใหม่แล้วดึงอีกครั้ง");
  }
}

function findAccount(accounts: MasterAccount[], cell: string) {
  const m = cell.match(ACC_RE);
  const num = (m?.[1] ?? m?.[2] ?? "").replace(/\D/g, "");
  const bank = normalizeBank(cell.split("/")[0] ?? "");
  if (!num) return null;
  const exact = accounts.filter((a) => a.number === num);
  if (exact.length === 1) return exact[0] ?? null;
  const tail = accounts.filter((a) => a.number.endsWith(num.slice(-4)) && (!bank || a.bank === bank));
  return tail.length === 1 ? tail[0] ?? null : null;
}

/** Sum amounts per master account; unmatched cells are reported. */
export function aggregate(p: BoPayload, accounts: MasterAccount[], cols = detectColumns(p), kind: BoKind = guessKind(p.title)) {
  validateDepositSummary(p, kind);
  const totals = new Map<string, { name: string; amount: number; count: number }>();
  const unmatched = new Map<string, number>();
  if (cols.accCol < 0 || cols.amtCol < 0) return { totals: [], unmatched: [], cols };
  for (const r of p.rows) {
    if (!includeRow(p, r, kind)) continue;
    const cell = (r[cols.accCol] ?? "").trim();
    const amt = Math.abs(toNum(r[cols.amtCol]));
    if (!cell || !amt) continue;
    const a = findAccount(accounts, cell);
    if (!a) { unmatched.set(cell, (unmatched.get(cell) ?? 0) + amt); continue; }
    const t = totals.get(a.name) ?? { name: a.name, amount: 0, count: 0 };
    t.amount = Math.round((t.amount + amt) * 100) / 100; t.count += p.summed ? Number(r[2]) || 1 : 1;
    totals.set(a.name, t);
  }
  return { totals: [...totals.values()], unmatched: [...unmatched].map(([cell, amount]) => ({ cell, amount })), cols };
}

/** Read headers and cells using the same column indexes, including hidden columns and deferred rows. */
export function readTableData(t: HTMLTableElement): { headers: string[]; rows: string[][] } {
  const text = (e: Element) => ((e as HTMLElement).innerText || e.textContent || "").trim();
  const shown = (e: Element) => (e as HTMLElement).style.display !== "none" && window.getComputedStyle(e).display !== "none";
  const header = t.tHead?.rows[0];
  const headers = header ? [...header.cells].filter(shown).map(text) : [];
  const dom = [...t.querySelectorAll<HTMLTableRowElement>("tbody tr")].filter((r) => r.cells.length > 1).map((r) => [...r.cells].filter(shown).map(text));
  const jq = (window as unknown as { jQuery?: any }).jQuery;
  try {
    if (jq?.fn?.dataTable?.isDataTable(t)) {
      const api = jq(t).DataTable();
      const idx = api.rows({ search: "applied" }).indexes().toArray() as number[];
      const cols = api.columns().indexes().toArray() as number[];
      const apiHeaders = cols.map((ci) => text(api.column(ci).header()));
      const tmp = document.createElement("div");
      const html = (v: unknown) => { tmp.innerHTML = String(v ?? ""); return (tmp.textContent || "").trim(); };
      // Never mix DOM cells with :visible API cells: hidden columns shift their positions.
      const rows = idx.map((ri) => cols.map((ci) => html(api.cell(ri, ci).render("display")))).filter((r) => r.length > 1);
      if (rows.length) return { headers: apiHeaders, rows };
    }
  } catch { /* Some backoffice tables expose an unavailable DataTables API. */ }
  return { headers, rows: dom };
}

export function readTableRows(t: HTMLTableElement): string[][] {
  return readTableData(t).rows;
}

/** Bookmarklet: reads every row (all DataTables pages when available) and copies JSON to the clipboard.
 * When the clipboard is blocked, it shows an on-page window with the data selected for manual copying. */
export const BOOKMARKLET = `javascript:(()=>{try{const t=[...document.querySelectorAll('table')].sort((a,b)=>b.rows.length-a.rows.length)[0];if(!t){alert('ไม่พบตาราง');return}const tx=e=>(e.innerText||e.textContent||'').trim();const extracted=(${readTableData.toString()})(t);const h=extracted.headers;let rows=extracted.rows;const visible=[...t.querySelectorAll('tbody tr')].filter(r=>r.cells.length>1).length;const kind=h.some(x=>/^to$/i.test(x))?'deposit':${guessKind.toString()}(document.title+' '+[...document.querySelectorAll('.btn-danger,.active')].map(tx).join(' '));const p={title:kind==='deposit'?'รายการเติมเงิน':'รายการถอน',headers:h,rows};const {accCol:ac,amtCol:am}=(${detectColumns.toString()})(p);if(ac<0||am<0){alert('หาคอลัมน์บัญชี/ยอดเงินไม่เจอ หัวตาราง: '+h.join(', '));return}const all=rows,original=rows.length;let total=original;try{const $=window.jQuery;if($&&$.fn.dataTable.isDataTable(t))total=$(t).DataTable().page.info().recordsDisplay||original}catch(e){}rows=rows.filter(r=>(${includeRow.toString()})(p,r,kind));const m=new Map();let accepted=0;for(const r of rows){const c=(r[ac]||'').replace(/\\s+/g,' ').trim();const v=Math.abs(parseFloat((r[am]||'').replace(/[^\\d.-]/g,''))||0);if(!c||!v||!(/\\/\\s*\\d[\\d-]{5,}\\s*$|\\d[\\d-]{5,}\\s*\\//).test(c))continue;const o=m.get(c)||[c,0,0];o[1]=Math.round((o[1]+v)*100)/100;o[2]++;accepted++;m.set(c,o)}const n=accepted;if(!n){const re=/\\/\\s*\\d[\\d-]{5,}\\s*$|\\d[\\d-]{5,}\\s*\\//;const acc=all.filter(r=>re.test(r[ac]||''));const si=h.findIndex(x=>x.trim()==='สถานะ'),di=h.findIndex(x=>x.trim()==='รายละเอียด');const s=acc[0];alert('ได้ 0 รายการ — ช่วยถ่ายรูปข้อความนี้ส่งให้ทีมงาน\\nพบบนหน้าจอ '+visible+' แถว · อ่านได้ '+original+'/'+total+' แถว · มีเลขบัญชี '+acc.length+' แถว'+(s?'\\nตัวอย่าง: สถานะ="'+(s[si]||'')+'" รายละเอียด="'+(s[di]||'')+'" To="'+s[ac]+'" ยอด="'+s[am]+'"':'')+'\\nหัวตาราง: '+h.join(' | '));return}rows=[...m.values()].map(o=>[o[0],String(o[1]),String(o[2])]);const d=JSON.stringify({title:p.title,headers:[h[ac],h[am],'n'],rows,summed:true,depositFilterVersion:kind==='deposit'?1:undefined});const ok=()=>alert('พบบนหน้าจอ '+visible+' แถว · อ่านได้ '+original+' แถว · สรุป '+n+' รายการ เป็น '+rows.length+' บัญชีแล้ว ไปวางในแอปตารางเทพ'+(original<total?' (อ่านได้แค่ '+original+' จาก '+total+' แถว — ตั้งให้ตารางแสดงทั้งหมดแล้วกดใหม่)':''));const box=()=>{const o=document.createElement('div');o.style.cssText='position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;font-family:sans-serif';o.innerHTML='<div style="background:#fff;color:#111;padding:16px;border-radius:12px;width:min(640px,92vw)"><b>เบราว์เซอร์ไม่ให้คัดลอกอัตโนมัติ</b><p style="margin:6px 0;font-size:14px">'+rows.length+' บัญชี · กด Ctrl+C (มือถือ: กดค้างแล้วเลือกคัดลอก) แล้วไปวางในแอปตารางเทพ</p><textarea readonly style="width:100%;height:200px;font:12px monospace;color:#111;background:#f5f5f5"></textarea><div style="text-align:right;margin-top:8px"><button data-c style="padding:6px 14px;margin-right:6px">คัดลอก</button><button data-x style="padding:6px 14px">ปิด</button></div></div>';const ta=o.querySelector('textarea');ta.value=d;o.querySelector('[data-x]').onclick=()=>o.remove();o.querySelector('[data-c]').onclick=()=>{ta.select();let s=false;try{s=document.execCommand('copy')}catch(e){}if(s){o.remove();ok()}else alert('คัดลอกไม่ได้ ให้กด Ctrl+C เอง')};document.body.appendChild(o);ta.focus();ta.select()};navigator.clipboard&&window.isSecureContext?navigator.clipboard.writeText(d).then(ok,box):box()}catch(e){alert('ผิดพลาด: '+e.message)}})()`;
