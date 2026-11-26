// Pure parsing of rows copied from the back-office site (bookmarklet) into per-account deposit/withdraw totals.
import { BANK_ALIASES, normalizeBank, toNum, type MasterAccount } from "./ledger";

export type CrossDayItem = { xferDay: string; doneDay?: string | undefined; xferTime?: string | undefined; doneTime?: string | undefined; amount: number; acc: string; ref: string };
export type BoPayload = { capturedAt?: number; withdrawalDay?: string; title: string; headers: string[]; rows: string[][]; crossDay?: { total: number; count: number; items?: CrossDayItem[] }; summed?: boolean; creditCut?: { total: number; count: number }; floating?: { total: number; count: number }; depositFilter?: { version: 1; day: string; included: number; excluded: number; otherDay?: number; status?: number; bonus?: number; noAccount?: number; byDay?: { day: string; count: number }[]; sample?: string; sampleReason?: string } };
export type BoKind = "deposit" | "withdraw";

// Withdraw page: "BANK/ชื่อ/เลข"; deposit page: "to:bank เลข/ชื่อ"
const ACC_RE = /\/\s*(\d[\d-]{5,})\s*$|(\d[\d-]{5,})\s*\//;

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
  if (/cc2pay/i.test(cell)) return null;
  const m = cell.match(ACC_RE);
  const num = (m?.[1] ?? m?.[2] ?? "").replace(/\D/g, "");
  const bank = normalizeBank(cell.split("/")[0] ?? "");
  if (!num) return null;
  const exact = accounts.filter((a) => a.number === num);
  // A full account number identifies one account. Last-4 must not attach a different number.
  if (num.length >= 6) return exact.length === 1 ? (exact[0] ?? null) : null;
  if (!(bank in BANK_ALIASES)) return null;
  const tail = accounts.filter((a) => a.number.endsWith(num) && normalizeBank(a.bank) === bank);
  return tail.length === 1 ? (tail[0] ?? null) : null;
}

/** Self-contained so the bookmark and paste validation use identical deposit rules. */
export function filterDeposits(p: BoPayload, day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("เลือกวันที่สำหรับยอดฝากก่อน");
  if (p.summed) {
    if (p.depositFilter?.version !== 1 || p.depositFilter.day !== day) {
      throw new Error("ยอดฝากนี้ยังไม่ได้ตรวจเวลาเติม หรือเป็นคนละวัน — ใช้บุ๊กมาร์กฝากใหม่สำหรับวันที่เลือก");
    }
    return p;
  }
  const headers = p.headers.map((h) => h.replace(/\s+/g, "").toLowerCase());
  const timeCol = headers.findIndex((h) => h.includes("เวลาเติม"));
  const statusCol = headers.findIndex((h) => h.includes("สถานะ"));
  if (timeCol < 0) throw new Error("ไม่พบคอลัมน์เวลาเติม — เปิดหน้ารายการเติมเงิน ไม่ใช้เวลาโอนแทน");
  const rows = p.rows.filter((r) => {
    if (r.some((c) => /bonus|โบนัส/i.test(c))) return false;
    if (statusCol >= 0 && (r[statusCol] ?? "").trim() !== "เติมเงินแล้ว") return false;
    const value = (r[timeCol] ?? "").trim();
    const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T]|$)/);
    const local = value.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T]|$)/);
    const parts = iso ? [iso[1], iso[2], iso[3]] : local ? [local[3], local[2], local[1]] : null;
    if (!parts) return false;
    const year = Number(parts[0]);
    const date = `${year > 2400 ? year - 543 : year}-${parts[1]}-${parts[2]}`;
    return date === day;
  });
  return { ...p, rows, depositFilter: { version: 1 as const, day, included: rows.length, excluded: p.rows.length - rows.length } };
}

export function importDay(tab: string) {
  const m = tab.match(/^(\d{2})\/?(\d{2})\/?(\d{2})$/);
  return m ? `${2500 + Number(m[3]) - 543}-${m[2]}-${m[1]}` : "";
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
    t.amount = Math.round((t.amount + amt) * 100) / 100; t.count += p.summed ? Number(r[2]) || 1 : 1;
    totals.set(a.name, t);
  }
  return { totals: [...totals.values()], unmatched: [...unmatched].map(([cell, amount]) => ({ cell, amount })), cols };
}

/** Bookmarklet: reads every row (all DataTables pages when available) and copies JSON to the clipboard.
 * When the clipboard is blocked, it shows an on-page window with the data selected for manual copying. */
function createBookmarklet(kind: BoKind) {
  const script = `javascript:(()=>{try{const t=[...document.querySelectorAll('table')].sort((a,b)=>b.rows.length-a.rows.length)[0];if(!t){alert('ไม่พบตาราง');return}const tx=e=>(e.innerText||e.textContent||'').trim();const h=[...t.querySelectorAll('thead th')].map(tx);let rows;const $=window.jQuery;if($&&$.fn.dataTable&&$.fn.dataTable.isDataTable(t)){rows=$(t).DataTable().rows({search:'applied'}).nodes().toArray().map(r=>[...r.cells].map(tx))}else{rows=[...t.querySelectorAll('tbody tr')].map(r=>[...r.cells].map(tx))}const sourceRows=rows;const dateCol=h.findIndex(x=>x.toLowerCase()==='datetime');const withdrawalDay=dateCol>=0&&rows.length?String(rows[0][dateCol]||'').slice(0,10):'';const singleWithdrawalDay=withdrawalDay&&rows.every(r=>String(r[dateCol]||'').slice(0,10)===withdrawalDay)?withdrawalDay:undefined;let filtered,fl=null,xd=null;const kind=IMPORT_KIND;if(kind==='deposit'){const dates=[...document.querySelectorAll('input')].map(e=>e.value||'').find(v=>/^\\d{4}-\\d{2}-\\d{2}/.test(v));const day=prompt('วันที่ยอดฝากตามเวลาเติม (YYYY-MM-DD)',dates?dates.slice(0,10):'');if(day===null)return;try{fl=FILTER_FLOATING({headers:h,rows},day.trim())}catch(e){}try{xd=FILTER_CROSSDAY({headers:h,rows},day.trim())}catch(e){}filtered=FILTER_DEPOSITS({title:document.title,headers:h,rows},day.trim());rows=filtered.rows}const R=/\\/\\s*\\d[\\d-]{5,}\\s*$|\\d[\\d-]{5,}\\s*\\//;const hits=h.map((_,i)=>(kind==='deposit'?sourceRows:rows).slice(0,50).filter(r=>R.test(r[i]||'')).length);const ac=hits.indexOf(Math.max(...hits,0));let am=-1;for(const k of ['ยอดโอนได้','ยอดเติม','ยอดฝาก','จำนวนเงิน','ยอดเงิน','ยอดถอน','Amount']){am=h.findIndex(x=>x.includes(k));if(am>=0)break}if(!hits[ac]||am<0){alert('หาคอลัมน์บัญชี/ยอดเงินไม่เจอ หัวตาราง: '+h.join(', '));return}const m=new Map();const wd=h.findIndex(x=>x.includes('ยอดถอน'));const cc={total:0,count:0};for(const r of rows){const c=(r[ac]||'').trim();if(kind==='deposit'&&!R.test(c))continue;if(kind==='withdraw'&&!R.test(c)){const w=Math.abs(parseFloat((r[wd>=0?wd:am]||'').replace(/[^\\d.-]/g,''))||0);if(w){cc.total=Math.round((cc.total+w)*100)/100;cc.count++}continue}const v=Math.abs(parseFloat((r[am]||'').replace(/[^\\d.-]/g,''))||0);if(!c||!v)continue;const o=m.get(c)||[c,0,0];o[1]=Math.round((o[1]+v)*100)/100;o[2]++;m.set(c,o)}const n=rows.length;rows=[...m.values()].map(o=>[o[0],String(o[1]),String(o[2])]);const a=document.querySelector('.btn-danger,.active');const d=JSON.stringify({title:document.title+' '+(a?tx(a):''),headers:[h[ac],h[am],'n'],rows,summed:true,capturedAt:Date.now(),...(kind==='withdraw'?{creditCut:cc,withdrawalDay:singleWithdrawalDay}:{}),...(filtered?{depositFilter:filtered.depositFilter}:{}),...(fl?{floating:{total:fl.total,count:fl.count}}:{}),...(xd&&xd.count?{crossDay:xd}:{})});const ok=()=>alert((filtered?'วันที่ '+filtered.depositFilter.day+' · ตัดออก '+filtered.depositFilter.excluded+' รายการ\\n':'')+(fl?'ฝากลอย SOS '+fl.count+' รายการ รวม '+fl.total.toFixed(2)+' บาท\\n':'')+(xd&&xd.count?'⚠ ยอดโอนข้ามวัน '+xd.count+' รายการ รวม '+xd.total.toFixed(2)+' บาท\\n':'')+(kind==='withdraw'?'ตัดเครดิต '+cc.count+' รายการ รวม '+cc.total.toFixed(2)+' บาท\\n':'')+'สรุป '+n+' รายการ เป็น '+rows.length+' บัญชีแล้ว ไปวางในแอปตารางเทพ');const box=()=>{const o=document.createElement('div');o.style.cssText='position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;font-family:sans-serif';o.innerHTML='<div style="background:#fff;color:#111;padding:16px;border-radius:12px;width:min(640px,92vw)"><b>เบราว์เซอร์ไม่ให้คัดลอกอัตโนมัติ</b><p style="margin:6px 0;font-size:14px">'+rows.length+' บัญชี · กด Ctrl+C (มือถือ: กดค้างแล้วเลือกคัดลอก) แล้วไปวางในแอปตารางเทพ</p><textarea readonly style="width:100%;height:200px;font:12px monospace;color:#111;background:#f5f5f5"></textarea><div style="text-align:right;margin-top:8px"><button data-c style="padding:6px 14px;margin-right:6px">คัดลอก</button><button data-x style="padding:6px 14px">ปิด</button></div></div>';const ta=o.querySelector('textarea');ta.value=d;o.querySelector('[data-x]').onclick=()=>o.remove();o.querySelector('[data-c]').onclick=()=>{ta.select();let s=false;try{s=document.execCommand('copy')}catch(e){}if(s){o.remove();ok()}else alert('คัดลอกไม่ได้ ให้กด Ctrl+C เอง')};document.body.appendChild(o);ta.focus();ta.select()};navigator.clipboard&&window.isSecureContext?navigator.clipboard.writeText(d).then(ok,box):box()}catch(e){alert('ผิดพลาด: '+e.message)}})()`;
  return script.replace("IMPORT_KIND", JSON.stringify(kind)).replace("FILTER_DEPOSITS", `(${filterDeposits.toString()})`).replace("FILTER_FLOATING", `(${filterFloating.toString()})`).replace("FILTER_CROSSDAY", `(${filterCrossDay.toString()})`);
}

export const DEPOSIT_BOOKMARKLET = createBookmarklet("deposit");
export const BOOKMARKLET = createBookmarklet("withdraw");

/** SOS floating deposits: completed, non-bonus top-ups on the fill day whose To/account cell has no account number. Self-contained (embedded in bookmarklet). */
export function filterFloating(p: { headers: string[]; rows: string[][] }, day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("เลือกวันที่สำหรับยอดฝากลอยก่อน");
  const h = p.headers.map((x) => x.replace(/\s+/g, "").toLowerCase());
  const timeCol = h.findIndex((x) => x.includes("เวลาเติม"));
  const xferCol = h.findIndex((x) => x.includes("เวลาโอน"));
  const statusCol = h.findIndex((x) => x.includes("สถานะ"));
  const toCol = h.findIndex((x) => x === "to" || x.includes("บัญชีรับ") || x.includes("ธนาคาร"));
  const amtCol = h.findIndex((x) => x.includes("ยอดเงิน") || x.includes("ยอดเติม") || x.includes("จำนวนเงิน"));
  if (timeCol < 0 || xferCol < 0 || statusCol < 0 || toCol < 0 || amtCol < 0) throw new Error("ไม่พบคอลัมน์เวลาโอน/เวลาเติม/สถานะ/To/ยอดเงิน");
  let total = 0, count = 0;
  for (const r of p.rows) {
    if (h.some((name, i) => /refer|username|type|รายละเอียด|ชื่อ|โปร/.test(name) && /bonus|โบนัส/i.test(r[i] || ""))) continue;
    const statusText = (r[statusCol] || "").replace(/[\u200B-\u200D\uFEFF\u2060]/g, "").replace(/\s+/g, " ").trim();
    if (!statusText.includes("เติมเงินแล้ว")) continue;
    if (/[1-9]/.test(r[xferCol] || "1")) continue;
    if (/\d{6,}/.test((r[toCol] || "").replace(/-/g, ""))) continue;
    const m = (r[timeCol] || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) continue;
    const y = Number(m[1]);
    if (`${y > 2400 ? y - 543 : y}-${m[2]}-${m[3]}` !== day) continue;
    const v = Math.abs(parseFloat((r[amtCol] || "").replace(/[^\d.-]/g, "")) || 0);
    if (!v) continue;
    total = Math.round((total + v) * 100) / 100; count++;
  }
  return { version: 1 as const, kind: "floating" as const, day, total, count };
}
export type FloatingPayload = ReturnType<typeof filterFloating>;

/** Open unfinished transfers on their transfer day; close completed cross-day transfers on the fill day.
 * Self-contained for embedding in the bookmarklet. */
export function filterCrossDay(p: { headers: string[]; rows: string[][] }, day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("เลือกวันที่สำหรับยอดคงค้างก่อน");
  const h = p.headers.map((x) => x.replace(/\s+/g, "").toLowerCase());
  const timeCol = h.findIndex((x) => x.includes("เวลาเติม"));
  const xferCol = h.findIndex((x) => x.includes("เวลาโอน"));
  const statusCol = h.findIndex((x) => x.includes("สถานะ"));
  const amtCol = h.findIndex((x) => x.includes("ยอดโอนได้") || x.includes("ยอดเงิน") || x.includes("ยอดเติม") || x.includes("จำนวนเงิน"));
  const toDay = (s: string) => {
    const v = (s || "").trim();
    const a = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
    const b = v.match(/^(\d{2})\/(\d{2})\/(\d{4})/);
    const q = a ? [a[1], a[2], a[3]] : b ? [b[3], b[2], b[1]] : null;
    if (!q) return "";
    const y = Number(q[0]);
    return `${y > 2400 ? y - 543 : y}-${q[1]}-${q[2]}`;
  };
  const accRe = /\/\s*(\d[\d-]{5,})\s*$|(\d[\d-]{5,})\s*\//;
  const sample = p.rows.slice(0, 50);
  const hits = p.headers.map((_, i) => sample.filter((r) => accRe.test(r[i] || "")).length);
  const accCol = Math.max(...hits, 0) > 0 ? hits.indexOf(Math.max(...hits)) : -1;
  const refCol = h.findIndex((x) => x.includes("refer") || x.includes("อ้างอิง") || x === "ref");
  let total = 0, count = 0;
  const items: CrossDayItem[] = [];
  if (xferCol < 0 || amtCol < 0 || statusCol < 0) return { total, count, items };
  for (const r of p.rows) {
    if (h.some((name, i) => /refer|username|type|รายละเอียด|ชื่อ|โปร/.test(name) && /bonus|โบนัส/i.test(r[i] || ""))) continue;
    const status = (r[statusCol] || "").replace(/[\u200B-\u200D\uFEFF\u2060]/g, "").replace(/\s+/g, " ").trim();
    if (/ยกเลิก|ปฏิเสธ|ไม่สำเร็จ|cancel|reject|fail/i.test(status)) continue;
    if (!/[1-9]/.test(r[xferCol] || "")) continue;
    const xd = toDay(r[xferCol] || "");
    const dd = status.includes("เติมเงินแล้ว") ? toDay(r[timeCol] || "") : "";
    if (!xd || (dd && (xd >= dd || (dd !== day && xd !== day))) || (!dd && xd !== day)) continue;
    const v = Math.abs(parseFloat((r[amtCol] || "").replace(/[^\d.-]/g, "")) || 0);
    if (!v) continue;
    total = Math.round((total + v) * 100) / 100; count++;
    const time = (s: string) => s.match(/[ T](\d{2}:\d{2})/)?.[1];
    items.push({ xferDay: xd, ...(dd ? { doneDay: dd, doneTime: time(r[timeCol] || "") } : {}), xferTime: time(r[xferCol] || ""), amount: v, acc: accCol >= 0 ? (r[accCol] || "").trim() : "", ref: refCol >= 0 ? (r[refCol] || "").trim() : "" });
  }
  return { total, count, items };
}

/** Resolve cross-day items to master account names (unmatched → ""). */
export function crossDayEntries(items: CrossDayItem[], accounts: MasterAccount[]) {
  return items.map((it) => ({ ...it, name: findAccount(accounts, it.acc)?.name ?? "" }));
}

export const FLOATING_BOOKMARKLET = `javascript:(()=>{try{const t=[...document.querySelectorAll('table')].sort((a,b)=>b.rows.length-a.rows.length)[0];if(!t){alert('ไม่พบตาราง');return}const tx=e=>(e.innerText||e.textContent||'').trim();const h=[...t.querySelectorAll('thead th')].map(tx);let rows;const $=window.jQuery;if($&&$.fn.dataTable&&$.fn.dataTable.isDataTable(t)){rows=$(t).DataTable().rows({search:'applied'}).nodes().toArray().map(r=>[...r.cells].map(tx))}else{rows=[...t.querySelectorAll('tbody tr')].map(r=>[...r.cells].map(tx))}const dates=[...document.querySelectorAll('input')].map(e=>e.value||'').find(v=>/^\\d{4}-\\d{2}-\\d{2}/.test(v));const day=prompt('วันที่ฝากลอยตามเวลาเติม (YYYY-MM-DD)',dates?dates.slice(0,10):'');if(day===null)return;const f=(${filterFloating.toString()})({headers:h,rows},day.trim());const d=JSON.stringify(f);const msg='ฝากลอย '+f.day+' · '+f.count+' รายการ · รวม '+f.total.toFixed(2)+' บาท';const ok=()=>alert(msg+'\\nคัดลอกแล้ว ไปวางในแอปตารางเทพ');navigator.clipboard&&window.isSecureContext?navigator.clipboard.writeText(d).then(ok,()=>prompt(msg+' — คัดลอกข้อความนี้',d)):prompt(msg+' — คัดลอกข้อความนี้',d)}catch(e){alert('ผิดพลาด: '+e.message)}})()`;
