export function normalizeHeader(value) {
  return value.replace(/[\u200B-\u200D\uFEFF↑↓▲▼▴▾]/g, "").replace(/\s+/g, " ").trim();
}
export function readBookmarkletTable(group = "auto") {
  const text = (element) => (element.textContent ?? "").trim();
  const score = (headers) => headers.reduce((n, h) => n + (/^(to|โอนจากธนาคาร|ยอดเงิน|ยอดโอนได้|เวลาเติม)$/i.test(normalizeHeader(h)) ? 1 : 0), 0);
  const candidates = [...document.querySelectorAll("table")].map((table) => {
    const headerRows = [...table.querySelectorAll("thead tr")].map((row) => [...row.children].flatMap((cell) => [text(cell), ...Array.from({ length: Math.max(0, Number(cell.getAttribute("colspan") ?? 1) - 1) }, () => "")]));
    const headers = headerRows.sort((a, b) => score(b) - score(a))[0] ?? [];
    return { table, headers };
  }).sort((a, b) => score(b.headers) - score(a.headers) || b.table.rows.length - a.table.rows.length);
  const selected = candidates[0];
  if (!selected)
    throw new Error("ไม่พบตาราง");
  const { table } = selected;
  const jq = window.jQuery;
  let headers = selected.headers;
  let rows;
  if (jq?.fn?.dataTable?.isDataTable(table)) {
    const api = jq(table).DataTable();
    headers = api.columns().header().toArray().map(text);
    const needed = headers.map((h) => group === "auto" || /^(to|โอนจากธนาคาร|ยอดโอนได้|ยอดเงิน|ยอดเติม|ยอดฝาก|จำนวนเงิน|ยอดถอน|amount|เวลาเติม|รายละเอียด|detail|description|สถานะ|status)$/i.test(normalizeHeader(h)));
    const strip = (v) => String(v ?? "").replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
    const indexes = api.rows({ search: "applied" }).indexes().toArray();
    const cols = headers.map((_, column) => !needed[column] ? null : typeof api.cells === "function" ? api.cells(indexes, column).render("display").toArray().map(strip) : indexes.map((i) => strip(api.cell(i, column).render("display"))));
    rows = indexes.map((_, r) => headers.map((_, column) => cols[column] ? cols[column][r] : ""));
  } else {
    const bodyRows = [...table.querySelectorAll("tbody tr")].filter((row) => !row.querySelector("td[colspan]"));
    const widths = new Set(bodyRows.map((row) => row.children.length));
    const namedHeaders = headers.filter((h) => normalizeHeader(h) !== "");
    // Remove phantom headers only when actual row widths prove the mapping.
    if (widths.size === 1 && !widths.has(headers.length)) {
      if (widths.has(namedHeaders.length)) headers = namedHeaders;
      else throw new Error("จำนวนหัวตารางไม่ตรงกับช่องข้อมูล — ไม่คัดลอกเพื่อป้องกันยอดและเวลาเติมผิดช่อง");
    } else if (widths.size > 1) {
      throw new Error("จำนวนช่องข้อมูลแต่ละแถวไม่ตรงกัน — ไม่คัดลอกเพื่อป้องกันยอดผิดช่อง");
    }
    rows = bodyRows.map((row) => [...row.children].map(text));
  }
  return { headers: headers.map(normalizeHeader), rows };
}
export function detectColumns(p) {
  const h = p.headers.map(normalizeHeader);
  const accountPattern = /\/\s*(\d[\d-]{5,})\s*$|(\d[\d-]{5,})\s*\//;
  const named = h.findIndex((x) => /^to$/i.test(x) || x === "โอนจากธนาคาร");
  const accHits = named >= 0 ? [] : h.map((_, i) => p.rows.filter((r) => accountPattern.test(r[i] ?? "")).length);
  const detected = accHits.indexOf(Math.max(...accHits, 0));
  const accCol = named >= 0 ? named : accHits[detected] ? detected : -1;
  const pref = ["ยอดโอนได้", "ยอดเงิน", "ยอดเติม", "ยอดฝาก", "จำนวนเงิน", "ยอดถอน", "Amount"];
  let amtCol = -1;
  for (const k of pref) {
    amtCol = h.findIndex((x) => x.includes(k));
    if (amtCol >= 0)
      break;
  }
  return { accCol, amtCol };
}
export function guessKind(title) {
  return /ถอน|withdraw/i.test(title) ? "withdraw" : "deposit";
}
export function isFloatingRow(p, row, accCol) {
  const cell = (row[accCol] ?? "").trim();
  if (p.summed) return cell === "ฝากลอย";
  const detail = p.headers.findIndex((h) => normalizeHeader(h) === "รายละเอียด" || /^(detail|description)$/i.test(normalizeHeader(h)));
  return /^(?:-|sos)?$/i.test(cell) && /\bsos\b/i.test(`${cell} ${row[detail] ?? ""}`);
}
export function filledDate(p, row) {
  const col = p.headers.findIndex((h) => normalizeHeader(h) === "เวลาเติม");
  const match = (row[col] ?? "").trim().match(/^(\d{4})-(\d{2})-(\d{2})(?:\s|$)/);
  if (!match)
    return "";
  const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return year >= 2000 && date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? `${match[1]}-${match[2]}-${match[3]}` : "";
}
export function includeRow(p, row, kind) {
  if (kind !== "deposit" || p.summed)
    return true;
  const headers = p.headers.map(normalizeHeader);
  const detail = headers.findIndex((h) => h === "รายละเอียด" || /^(detail|description)$/i.test(h));
  if (detail >= 0 && /bonus|โบนัส/i.test(row[detail] ?? ""))
    return false;
  const status = headers.findIndex((h) => h === "สถานะ" || /^status$/i.test(h));
  return status < 0 || (row[status] ?? "").trim() === "เติมเงินแล้ว";
}
