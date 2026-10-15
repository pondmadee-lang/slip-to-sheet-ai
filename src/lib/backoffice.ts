// Pure parsing of rows copied from the back-office site (bookmarklet) into per-account deposit/withdraw totals.
import { normalizeBank, toNum, type MasterAccount } from "./ledger";

export type BoPayload = { title: string; headers: string[]; rows: string[][] };
export type BoKind = "deposit" | "withdraw";

const ACC_RE = /\/\s*(\d[\d-]{5,})\s*$/;

/** Pick the column holding our bank account ("BANK/ชื่อ/เลข") and the amount column. */
export function detectColumns(p: BoPayload) {
  const h = p.headers.map((x) => x.trim());
  const sample = p.rows.slice(0, 50);
  const accHits = h.map((_, i) => sample.filter((r) => ACC_RE.test(r[i] ?? "")).length);
  const accCol = accHits.indexOf(Math.max(...accHits, 0));
  const pref = ["ยอดโอนได้", "ยอดเติม", "ยอดฝาก", "จำนวนเงิน", "ยอดเงิน", "ยอดถอน", "Amount"];
  let amtCol = -1;
  for (const k of pref) { amtCol = h.findIndex((x) => x.includes(k)); if (amtCol >= 0) break; }
  return { accCol: accHits[accCol] ? accCol : -1, amtCol };
}

export function guessKind(title: string): BoKind {
  return /ถอน|withdraw/i.test(title) ? "withdraw" : "deposit";
}

function findAccount(accounts: MasterAccount[], cell: string) {
  const num = (cell.match(ACC_RE)?.[1] ?? "").replace(/\D/g, "");
  const bank = normalizeBank(cell.split("/")[0] ?? "");
  if (!num) return null;
  const exact = accounts.filter((a) => a.number === num);
  if (exact.length === 1) return exact[0]!;
  const tail = accounts.filter((a) => a.number.endsWith(num.slice(-4)) && (!bank || a.bank === bank));
  return tail.length === 1 ? tail[0]! : null;
}

/** Sum amounts per master account; unmatched cells are reported. */
export function aggregate(p: BoPayload, accounts: MasterAccount[], cols = detectColumns(p)) {
  const totals = new Map<string, { name: string; amount: number; count: number }>();
  const unmatched = new Map<string, number>();
  if (cols.accCol < 0 || cols.amtCol < 0) return { totals: [], unmatched: [], cols };
  for (const r of p.rows) {
    const cell = (r[cols.accCol] ?? "").trim();
    const amt = Math.abs(toNum(r[cols.amtCol]));
    if (!cell || !amt) continue;
    const a = findAccount(accounts, cell);
    if (!a) { unmatched.set(cell, (unmatched.get(cell) ?? 0) + amt); continue; }
    const t = totals.get(a.name) ?? { name: a.name, amount: 0, count: 0 };
    t.amount = Math.round((t.amount + amt) * 100) / 100; t.count++;
    totals.set(a.name, t);
  }
  return { totals: [...totals.values()], unmatched: [...unmatched].map(([cell, amount]) => ({ cell, amount })), cols };
}

/** Bookmarklet: reads every row (all DataTables pages when available) and copies JSON to the clipboard. */
export const BOOKMARKLET = `javascript:(()=>{try{const t=[...document.querySelectorAll('table')].sort((a,b)=>b.rows.length-a.rows.length)[0];if(!t){alert('ไม่พบตาราง');return}const tx=e=>(e.innerText||e.textContent||'').trim();const h=[...t.querySelectorAll('thead th')].map(tx);let rows;const $=window.jQuery;if($&&$.fn.dataTable&&$.fn.dataTable.isDataTable(t)){rows=$(t).DataTable().rows({search:'applied'}).nodes().toArray().map(r=>[...r.cells].map(tx))}else{rows=[...t.querySelectorAll('tbody tr')].map(r=>[...r.cells].map(tx))}const a=document.querySelector('.btn-danger,.active');const d=JSON.stringify({title:document.title+' '+(a?tx(a):''),headers:h,rows});const ok=()=>alert('คัดลอก '+rows.length+' รายการแล้ว ไปวางในแอปตารางเทพ');navigator.clipboard?navigator.clipboard.writeText(d).then(ok,()=>prompt('คัดลอกข้อความนี้',d)):prompt('คัดลอกข้อความนี้',d)}catch(e){alert('ผิดพลาด: '+e.message)}})()`;
