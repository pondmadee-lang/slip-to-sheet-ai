// Pure helpers to find erroring formula cells and propose a repaired formula.
export const ERRORS = ["#REF!", "#VALUE!", "#DIV/0!", "#N/A", "#NAME?", "#ERROR!", "#NUM!", "#NULL!"];
export type FormulaIssue = { tab: string; cell: string; error: string; formula: string; suggestion: string | null; source: string | null; blockers: string[] };

export function colName(i: number): string {
  let s = "";
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

/** Shift relative row numbers (not $-anchored) in A1 refs by `delta`. Strings stay untouched. */
export function shiftRows(formula: string, delta: number): string {
  if (!delta) return formula;
  return formula.split(/("(?:[^"]|"")*")/).map((part, i) =>
    i % 2 ? part : part.replace(/(\$?[A-Z]{1,3})(\$?)(\d+)\b/g, (m, col: string, abs: string, row: string) =>
      abs ? m : `${col}${Math.max(1, Number(row) + delta)}`),
  ).join("");
}

const isErr = (v: string | undefined) => !!v && ERRORS.some((e) => v.startsWith(e));

export function findFormulaErrors(tab: string, formulas: string[][], values: string[][], master: string[][] | null): FormulaIssue[] {
  const out: FormulaIssue[] = [];
  formulas.forEach((row, r) => row.forEach((f, c) => {
    const v = values[r]?.[c];
    if (!f.startsWith("=") || !isErr(v)) return;
    const cell = `${colName(c)}${r + 1}`;
    let suggestion: string | null = null;
    let source: string | null = null;
    const m = master?.[r]?.[c];
    if (m && m.startsWith("=") && m !== f) { suggestion = m; source = `ต้นฉบับ!${cell}`; }
    else {
      for (const d of [-1, 1, -2, 2, -3, 3]) {
        const nf = formulas[r + d]?.[c];
        if (nf && nf.startsWith("=") && !isErr(values[r + d]?.[c])) {
          const s = shiftRows(nf, -d);
          if (s !== f) { suggestion = s; source = `${colName(c)}${r + d + 1}`; }
          break;
        }
      }
    }
    // ARRAYFORMULA #REF! usually means typed values sit in its output area and block the spill.
    const blockers: string[] = [];
    if (/ARRAYFORMULA|MAP\(/i.test(f) && (v ?? "").startsWith("#REF!")) {
      for (let rr = r + 1; rr < formulas.length; rr++) {
        const x = formulas[rr]?.[c];
        if (x && !x.startsWith("=")) blockers.push(`${colName(c)}${rr + 1}`);
      }
      if (blockers.length && suggestion === null) source = "ค่าที่พิมพ์ทับ";
    }
    out.push({ tab, cell, error: v ?? "", formula: f, suggestion, source, blockers });
  }));
  return out;
}
