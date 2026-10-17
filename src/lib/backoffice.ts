// Pure parsing of rows copied from the back-office site (bookmarklet) into per-account deposit/withdraw totals.
import helperSource from "./backoffice-bookmarklet.js?raw";
import { normalizeHeader, readBookmarkletTable, detectColumns, guessKind, filledDate, includeRow, isFloatingRow } from "./backoffice-bookmarklet.js";
export { normalizeHeader, readBookmarkletTable, detectColumns, guessKind, filledDate, includeRow, isFloatingRow } from "./backoffice-bookmarklet.js";
import { normalizeBank, toNum, type MasterAccount } from "./ledger";

export type BoPayload = { title: string; headers: string[]; rows: string[][]; summed?: boolean; depositFilterVersion?: number; importGroup?: BoImportGroup };
export type BoKind = "deposit" | "withdraw";
export type BoImportGroup = "deposit" | "withdraw" | "floating";
export const IMPORT_GROUPS = ["deposit", "withdraw", "floating"] as const;

// Withdraw page: "BANK/ชื่อ/เลข"; deposit page: "to:bank เลข/ชื่อ"
const ACC_RE = /\/\s*(\d[\d-]{5,})\s*$|(\d[\d-]{5,})\s*\//;


/** Read one real header row, not flattened filter rows. DataTables cell access preserves hidden/deferred columns. */

/** Pick the column holding our bank account ("BANK/ชื่อ/เลข") and the amount column. */


/** Read the displayed local calendar date without timezone conversion. Self-contained for the bookmarklet. */

export function depositDateForTab(tab: string): string {
  const m = tab.match(/^(\d{2})\/?(\d{2})\/?(\d{2})$/);
  if (!m) throw new Error("วันที่แท็บไม่ถูกต้อง");
  return `${2500 + Number(m[3]) - 543}-${m[2]}-${m[1]}`;
}

/** Self-contained so the bookmarklet runs exactly the same filtering before summing. */

export function validateDepositSummary(p: BoPayload, kind: BoKind) {
  if (kind === "deposit" && p.summed && p.depositFilterVersion !== 3) {
    throw new Error("ข้อมูลฝากจากบุ๊กมาร์กเก่ายังไม่รองรับฝากลอย SOS และวันที่เวลาเติม — เปลี่ยนบุ๊กมาร์กเป็นโค้ดใหม่แล้วดึงอีกครั้ง");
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

export const CREDIT_CUT_CELL = "ตัดเครดิต";

/** Sum amounts per master account; unmatched cells are reported.
 * Withdraw rows without a bank account are credit cuts: summed separately from their ยอดถอน amount, never assigned to an account. */
export function aggregate(p: BoPayload, accounts: MasterAccount[], cols = detectColumns(p), kind: BoKind = guessKind(p.title), tab?: string) {
  validateDepositSummary(p, kind);
  const totals = new Map<string, { name: string; amount: number; count: number }>();
  const unmatched = new Map<string, number>();
  const creditCut = { amount: 0, count: 0 };
  const floating = { amount: 0, count: 0 };
  const otherDates = { amount: 0, count: 0 };
  const selectedDate = kind === "deposit" && tab ? depositDateForTab(tab) : "";
  if (cols.accCol < 0 || cols.amtCol < 0) return { totals: [], unmatched: [], cols, creditCut, floating, otherDates };
  const wdCol = p.headers.findIndex((x) => x.includes("ยอดถอน"));
  for (const r of p.rows) {
    if (!includeRow(p, r, kind)) continue;
    if (selectedDate) {
      const date = filledDate(p, r);
      if (!date) throw new Error("ไม่พบวันที่เวลาเติม — ดึงข้อมูลใหม่ด้วยบุ๊กมาร์กใหม่ก่อนบันทึก");
      if (date !== selectedDate) {
        otherDates.amount = Math.round((otherDates.amount + Math.abs(toNum(r[cols.amtCol]))) * 100) / 100;
        otherDates.count += p.summed ? Number(r[2]) || 1 : 1;
        continue;
      }
    }
    const cell = (r[cols.accCol] ?? "").trim();
    if (kind === "deposit" && isFloatingRow(p, r, cols.accCol)) {
      const amount = Math.abs(toNum(r[cols.amtCol]));
      if (amount) { floating.amount = Math.round((floating.amount + amount) * 100) / 100; floating.count += p.summed ? Number(r[2]) || 1 : 1; }
      continue;
    }
    if (kind === "withdraw" && (p.summed ? cell === CREDIT_CUT_CELL : !ACC_RE.test(cell))) {
      const v = Math.abs(toNum(p.summed ? r[cols.amtCol] : r[wdCol >= 0 ? wdCol : cols.amtCol]));
      if (v) { creditCut.amount = Math.round((creditCut.amount + v) * 100) / 100; creditCut.count += p.summed ? Number(r[2]) || 1 : 1; }
      continue;
    }
    const amt = Math.abs(toNum(r[cols.amtCol]));
    if (!cell || !amt) continue;
    const a = findAccount(accounts, cell);
    if (!a) { unmatched.set(cell, (unmatched.get(cell) ?? 0) + amt); continue; }
    const t = totals.get(a.name) ?? { name: a.name, amount: 0, count: 0 };
    t.amount = Math.round((t.amount + amt) * 100) / 100; t.count += p.summed ? Number(r[2]) || 1 : 1;
    totals.set(a.name, t);
  }
  return { totals: [...totals.values()], unmatched: [...unmatched].map(([cell, amount]) => ({ cell, amount })), cols, creditCut, floating, otherDates };
}

/** Bookmarklet: reads every row (all DataTables pages when available) and copies JSON to the clipboard.
 * When the clipboard is blocked, it shows an on-page window with the data selected for manual copying. */
export function createBookmarklet(group: BoImportGroup | "auto" = "auto") {
return `javascript:(()=>{try{${helperSource.replace(/^export /gm, "")}const group=${JSON.stringify(group)};const {headers:h,rows:sourceRows}=readBookmarkletTable(group);const tx=e=>(e.textContent||'').trim();let rows=sourceRows;const kind=h.some(x=>/^to$/i.test(x))?'deposit':guessKind(document.title+' '+[...document.querySelectorAll('.btn-danger,.active')].map(tx).join(' '));if(group!=='auto'&&((group==='withdraw')!==(kind==='withdraw'))){alert('เปิดหน้ารายการให้ตรงกับบุ๊กมาร์กที่เลือก');return}const p={title:kind==='deposit'?'รายการเติมเงิน':'รายการถอน',headers:h,rows};const {accCol:ac,amtCol:am}=detectColumns(p);if(ac<0||am<0){alert('หาคอลัมน์บัญชี/ยอดเงินไม่เจอ หัวตาราง: '+h.join(', '));return}rows=rows.filter(r=>includeRow(p,r,kind)&&(group==='auto'||group==='withdraw'||(group==='floating'?isFloatingRow(p,r,ac):!isFloatingRow(p,r,ac))));const m=new Map();const fd=filledDate;const wc=h.findIndex(x=>x.includes('ยอดถอน'));const num=x=>Math.abs(parseFloat((x||'').replace(/[^\\d.-]/g,''))||0);for(const r of rows){let c=(r[ac]||'').trim();let v=num(r[am]);if(!(/\\/\\s*\\d[\\d-]{5,}\\s*$|\\d[\\d-]{5,}\\s*\\//).test(c)){if(kind==='deposit'){if(!isFloatingRow(p,r,ac))continue;c='ฝากลอย'}else{c='ตัดเครดิต';v=num(r[wc>=0?wc:am])}}if(!v)continue;const dt=kind==='deposit'?fd(p,r):'';if(kind==='deposit'&&!dt){alert('ไม่พบวันที่เวลาเติมในรายการฝาก กรุณาตรวจข้อมูลก่อนดึงใหม่');return}const key=JSON.stringify([c,dt]);const o=m.get(key)||[c,0,0,dt];o[1]=Math.round((o[1]+v)*100)/100;o[2]++;m.set(key,o)}if(rows.length&&!m.size){alert('อ่านรายการได้ แต่ไม่พบยอดบัญชี — ไม่คัดลอกข้อมูลว่าง กรุณาส่งภาพหัวตารางให้ตรวจสอบ: '+h.join(', '));return}if(group!=='auto'&&!m.size){alert('ไม่พบยอดในกลุ่มที่เลือก — ไม่คัดลอกข้อมูลว่าง');return}const n=[...m.values()].reduce((s,o)=>s+o[2],0);rows=[...m.values()].map(o=>[o[0],String(o[1]),String(o[2]),o[3]]);const d=JSON.stringify({title:p.title,headers:[h[ac],h[am],'n','เวลาเติม'],rows,summed:true,importGroup:group==='auto'?undefined:group,depositFilterVersion:kind==='deposit'?3:undefined});const ok=()=>alert('สรุป '+n+' รายการ เป็น '+rows.length+' กลุ่มบัญชี/ยอดแยกแล้ว ไปวางในแอปตารางเทพ');const box=()=>{const o=document.createElement('div');o.style.cssText='position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;font-family:sans-serif';o.innerHTML='<div style="background:#fff;color:#111;padding:16px;border-radius:12px;width:min(640px,92vw)"><b>เบราว์เซอร์ไม่ให้คัดลอกอัตโนมัติ</b><p style="margin:6px 0;font-size:14px">'+rows.length+' บัญชี · กด Ctrl+C (มือถือ: กดค้างแล้วเลือกคัดลอก) แล้วไปวางในแอปตารางเทพ</p><textarea readonly style="width:100%;height:200px;font:12px monospace;color:#111;background:#f5f5f5"></textarea><div style="text-align:right;margin-top:8px"><button data-c style="padding:6px 14px;margin-right:6px">คัดลอก</button><button data-x style="padding:6px 14px">ปิด</button></div></div>';const ta=o.querySelector('textarea');ta.value=d;o.querySelector('[data-x]').onclick=()=>o.remove();o.querySelector('[data-c]').onclick=()=>{ta.select();let s=false;try{s=document.execCommand('copy')}catch(e){}if(s){o.remove();ok()}else alert('คัดลอกไม่ได้ ให้กด Ctrl+C เอง')};document.body.appendChild(o);ta.focus();ta.select()};navigator.clipboard&&window.isSecureContext?navigator.clipboard.writeText(d).then(ok,box):box()}catch(e){alert('ผิดพลาด: '+e.message)}})()`;

}
export const BOOKMARKLET = createBookmarklet();
export const BOOKMARKLETS = { deposit: createBookmarklet("deposit"), withdraw: createBookmarklet("withdraw"), floating: createBookmarklet("floating") };
