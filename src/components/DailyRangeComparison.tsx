import { useState } from "react";
import { CalendarRange, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { amtTone, fmtBaht } from "@/lib/ledger";
import { dailyRangeTotals, rangeTabs, tabISO, type DailyComparisonSource } from "@/lib/daily-comparison";

type Range = [string, string];
type Result = { a: ReturnType<typeof dailyRangeTotals>; b: ReturnType<typeof dailyRangeTotals>; ranges: [Range, Range] };
export function DailyRangeComparison({ tabs, current, loadDay }: { tabs: string[]; current: string; loadDay: (tab: string) => Promise<DailyComparisonSource> }) {
  const [open, setOpen] = useState(false);
  const [a, setA] = useState<Range>([tabISO(current), tabISO(current)]);
  const [b, setB] = useState<Range>([tabISO(current), tabISO(current)]);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState("");
  const valid = [...a, ...b].every(Boolean) && a[0] <= a[1] && b[0] <= b[1];
  const compare = async () => {
    if (!valid) return;
    setBusy(true); setError(""); setResult(null); setProgress(0);
    const ta = rangeTabs(tabs, ...a), tb = rangeTabs(tabs, ...b);
    const unique = [...new Set([...ta, ...tb])];
    const loaded = new Map<string, DailyComparisonSource>();
    try {
      for (const tab of unique) { loaded.set(tab, await loadDay(tab)); setProgress(loaded.size); }
      const values = (keys: string[]) => keys.flatMap((k) => { const d = loaded.get(k); return d ? [d] : []; });
      setResult({ a: dailyRangeTotals(values(ta)), b: dailyRangeTotals(values(tb)), ranges: [[...a], [...b]] });
    } catch (e) { setError(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่"); }
    finally { setBusy(false); }
  };
  const editRange = (set: (r: Range) => void, next: Range) => { set(next); setResult(null); setError(""); };
  const controls = (name: string, range: Range, set: (r: Range) => void) => (
    <fieldset className="min-w-0">
      <legend className="mb-2 text-sm font-semibold">ช่วง {name}</legend>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {(["ตั้งแต่วันที่", "ถึงวันที่"] as const).map((label, i) => <label key={label} className="min-w-0 text-xs text-muted-foreground">{label}<input type="date" aria-label={`ช่วง ${name} ${label}`} value={range[i]} disabled={busy} onChange={(e) => editRange(set, i === 0 ? [e.target.value, range[1]] : [range[0], e.target.value])} className="mt-1 block h-10 w-full min-w-0 rounded-md border border-input bg-card px-2 text-sm text-foreground" /></label>)}
      </div>
    </fieldset>
  );
  const rows = result ? [
    ["ยอดฝากลอย", result.a.floating, result.b.floating],
    ["ยอดตัดเครดิต", result.a.creditCut, result.b.creditCut],
    ["ยอดสุทธิรวม", result.a.grand, result.b.grand],
  ] as const : [];
  const displayDate = (iso: string) => { const [y, m, d] = iso.split("-"); return `${d}/${m}/${Number(y) + 543}`; };
  return <section aria-label="เปรียบเทียบสองช่วงวันที่" className="mb-4 border-y border-border py-4">
    <Button variant={open ? "default" : "outline"} size="sm" onClick={() => setOpen(!open)} aria-expanded={open}><CalendarRange size={16} />{open ? "ปิดเปรียบเทียบช่วงวันที่" : "เปรียบเทียบช่วงวันที่"}</Button>
    {open && <div className="mt-4 space-y-4">
      <div className="grid max-w-3xl grid-cols-1 gap-4 lg:grid-cols-2">{controls("A", a, setA)}{controls("B", b, setB)}</div>
      {!valid && <p role="alert" className="text-sm text-destructive">กรุณาเลือกวันที่ให้ครบ โดยวันเริ่มต้นต้องไม่เกินวันสิ้นสุด</p>}
      <div className="flex flex-wrap items-center gap-3"><Button disabled={!valid || busy} onClick={compare}>{busy ? <Loader2 className="animate-spin" size={16} /> : <CalendarRange size={16} />}{busy ? `กำลังโหลด ${progress} วัน` : "เปรียบเทียบ"}</Button><span className="text-xs text-muted-foreground">ยอดสุทธิรวม = สุทธิบัญชีรายวัน + ฝากลอย − ตัดเครดิต</span></div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      {result && <>
        <div className="flex flex-wrap gap-x-6 gap-y-1 text-xs text-muted-foreground">{result.ranges.map((r, i) => <p key={i}>ช่วง {i === 0 ? "A" : "B"}: {displayDate(r[0])} – {displayDate(r[1])} · มีข้อมูล {i === 0 ? result.a.days : result.b.days} วัน</p>)}</div>
        {(result.a.days === 0 || result.b.days === 0) && <p className="text-sm text-muted-foreground">ช่วงที่ไม่มีแท็บรายวันแสดงยอดเป็น 0</p>}
        <div className="overflow-x-auto"><table className="w-full min-w-[540px] max-w-3xl text-sm"><thead><tr className="border-b border-border text-xs text-muted-foreground"><th className="py-3 text-left">ยอด (บาท)</th><th className="text-right">ช่วง A</th><th className="text-right">ช่วง B</th><th className="text-right">ผลต่าง (B − A)</th></tr></thead><tbody>{rows.map(([label, va, vb]) => { const diff = Math.round((vb - va) * 100) / 100; return <tr key={label} className="border-b border-border"><th className="py-3 text-left font-medium">{label}</th>{[va, vb, diff].map((v, i) => <td key={i} className={`text-right font-mono ${amtTone(v)} ${i === 2 ? "font-semibold" : ""}`}>{fmtBaht(v)}</td>)}</tr>; })}</tbody></table></div>
      </>}
    </div>}
  </section>;
}