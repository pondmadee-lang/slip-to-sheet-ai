import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { Download, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { getMonthly } from "@/lib/admin.functions";
import { amtTone, fmtBaht, dg } from "@/lib/ledger";
import { Nav } from "@/components/Nav";
import { PageSticker } from "@/components/PageSticker";
import { Button } from "@/components/ui/button";

const monthQuery = (month: string) => queryOptions({ queryKey: ["monthly", month], queryFn: () => getMonthly({ data: { month } }), staleTime: Infinity, retry: false });
const MONTHS = ["", "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const label = (mm: string) => `${MONTHS[Number(mm.slice(0, 2))] ?? mm} 25${mm.slice(2)}`;
const columns = [
  ["deposit", "ฝาก"], ["withdraw", "ถอน"], ["pending", "ค่าคงค้าง"], ["fee", "ค่าธรรมเนียม"],
  ["withdrawn", "กดเงิน"], ["moved", "ย้ายเงิน"], ["received", "รับเงิน"], ["net", "สุทธิรายการเงิน"],
] as const;
type Amounts = Record<(typeof columns)[number][0], number>;
type Monthly = Awaited<ReturnType<typeof getMonthly>>;
const totalAmounts = (rows: Amounts[]): Amounts => Object.fromEntries(columns.map(([k]) => [k, rows.reduce((n, r) => n + r[k], 0)])) as Amounts;
/** Sum per-account daily rows into account rows (same shape as data.accounts). */
function aggregate(rows: Monthly["accountDays"]): Monthly["accounts"] {
  const m = new Map<string, Monthly["accounts"][number]>();
  for (const r of rows) {
    const { day: _d, ...rest } = r;
    const a = m.get(r.name);
    if (!a) { m.set(r.name, { ...rest }); continue; }
    for (const [k] of columns) a[k] += r[k];
    a.count += r.count;
  }
  return [...m.values()].sort((x, y) => y.count - x.count);
}
const displayDay = (day: string) => dg(day).replace(/^(\d\d)(\d\d)(\d\d)$/, "$1/$2/$3");
/** Deposit merged with floating deposits; withdraw merged with credit cuts. */
const mergeKey = (k: (typeof columns)[number][0], base: number, float: number, cut: number) => (k === "deposit" ? base + float : k === "withdraw" ? base + cut : base);
const mergedLabel = (k: string, l: string, withExtras: boolean) => (withExtras && k === "deposit" ? "ฝาก (รวมฝากลอย)" : withExtras && k === "withdraw" ? "ถอน (รวมตัดเครดิต)" : l);

export const Route = createFileRoute("/monthly")({
  validateSearch: z.object({ m: z.string().regex(/^\d{4}$/).optional() }),
  loaderDeps: ({ search }) => ({ m: search.m ?? "" }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(monthQuery(deps.m)),
  head: () => ({ meta: [
    { title: "สรุปรายเดือน — ตารางเทพ" },
    { name: "description", content: "ยอดรายเดือนแยกบัญชี หมวดหมู่ และรายวัน พร้อมฝากรวมฝากลอย ถอนรวมตัดเครดิต ผลกำไร และส่งออก Excel" },
    { property: "og:title", content: "สรุปรายเดือน — ตารางเทพ" },
    { property: "og:description", content: "สรุปรายบัญชีและทุกหมวดหมู่ของทั้งเดือนจากตารางเทพ" },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: MonthlyPage,
});

function MonthlyPage() {
  const { m } = Route.useSearch();
  const { data } = useSuspenseQuery(monthQuery(m ?? ""));
  const navigate = useNavigate({ from: "/monthly" });
  const [tab, setTab] = useState<"acc" | "category" | "day">("acc");
  const [account, setAccount] = useState("");
  const [search, setSearch] = useState("");
  const [exporting, setExporting] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [cmp, setCmp] = useState(false);
  const [cmpA, setCmpA] = useState<[string, string]>(["", ""]);
  const [cmpB, setCmpB] = useState<[string, string]>(["", ""]);
  const dayKeys = data.days.map((d) => d.day);
  const fi = Math.max(0, dayKeys.indexOf(from)), tiRaw = dayKeys.indexOf(to), ti = tiRaw < 0 ? dayKeys.length - 1 : tiRaw;
  const ranged = !!(from || to);
  const allowed = new Set(dayKeys.slice(Math.min(fi, ti), Math.max(fi, ti) + 1));
  const rangeAccounts = ranged ? aggregate(data.accountDays.filter((a) => allowed.has(a.day))) : data.accounts;
  const selected = data.accounts.some((a) => a.name === account) ? account : "";
  const accounts = selected ? rangeAccounts.filter((a) => a.name === selected) : rangeAccounts;
  const days = (selected ? data.accountDays.filter((a) => a.name === selected) : data.days).filter((d) => allowed.has(d.day));
  const totals = totalAmounts(accounts);
  const visibleAccounts = accounts.filter((a) => a.name.toLowerCase().includes(search.trim().toLowerCase()));
  const floatDays = (data.floating ?? []).filter((f) => allowed.has(f.day) && f.count > 0);
  const floatTotal = Math.round(floatDays.reduce((n, f) => n + f.total, 0) * 100) / 100;
  const floatCount = floatDays.reduce((n, f) => n + f.count, 0);
  const cutDays = (data.creditCut ?? []).filter((f) => allowed.has(f.day) && f.count > 0);
  const cutTotal = Math.round(cutDays.reduce((n, f) => n + f.total, 0) * 100) / 100;
  const cutCount = cutDays.reduce((n, f) => n + f.count, 0);
  // Floating deposits and credit cuts belong to no account, so they merge only in the all-accounts view.
  const floatAdd = selected ? 0 : floatTotal, cutAdd = selected ? 0 : cutTotal;
  const mergedDep = Math.round((totals.deposit + floatAdd) * 100) / 100;
  const mergedWd = Math.round((totals.withdraw + cutAdd) * 100) / 100;
  const profit = Math.round((mergedDep - mergedWd) * 100) / 100;
  const extra = new Map<string, { float: number; cut: number }>();
  for (const f of data.floating ?? []) extra.set(f.day, { float: f.total, cut: 0 });
  for (const c of data.creditCut ?? []) extra.set(c.day, { float: extra.get(c.day)?.float ?? 0, cut: c.total });
  const rangeSum = (rf: string, rt: string) => {
    const i0 = rf ? dayKeys.indexOf(rf) : 0, i1 = rt ? dayKeys.indexOf(rt) : dayKeys.length - 1;
    const [lo, hi] = i0 <= i1 ? [Math.max(0, i0), Math.max(0, i1)] : [Math.max(0, i1), Math.max(0, i0)];
    let net = 0, float = 0, cut = 0, dep = 0, wd = 0;
    for (const k of dayKeys.slice(lo, hi + 1)) { const d = data.days.find((x) => x.day === k); if (d) { net += d.net; dep += d.deposit; wd += d.withdraw; } float += extra.get(k)?.float ?? 0; cut += extra.get(k)?.cut ?? 0; }
    return { net, dep: dep + float, wd: wd + cut, profit: (dep + float) - (wd + cut), days: hi - lo + 1 };
  };
  const toggleCmp = () => {
    if (cmp) { setCmp(false); return; }
    const mid = Math.max(1, Math.floor(dayKeys.length / 2));
    setCmpA(["", dayKeys[mid - 1] ?? ""]);
    setCmpB([dayKeys[mid] ?? "", ""]);
    setCmp(true);
  };
  const exportData = async () => {
    setExporting(true);
    try { await exportXlsx(data.month, selected, accounts, days, totals, selected ? null : { extra, floatTotal, cutTotal }); }
    catch { toast.error("ดาวน์โหลดไม่สำเร็จ กรุณาลองใหม่"); }
    finally { setExporting(false); }
  };

  return <div className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
    <Nav />
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div><div className="flex items-center gap-3"><h1 className="font-display text-3xl font-bold">สรุปรายเดือน</h1><PageSticker name="money" className="-rotate-6" /></div><p className="mt-1 text-sm text-muted-foreground">{data.month ? label(data.month) : "ยังไม่มีข้อมูลรายเดือน"} · {allowed.size} วัน · {accounts.length} บัญชี</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="เดือน" value={data.month} onChange={(e) => { setAccount(""); setSearch(""); setFrom(""); setTo(""); void navigate({ search: { m: e.target.value } }); }} className="h-10 rounded-md border border-input bg-card px-3 text-sm">
          {!data.months.length && <option value="">ไม่มีเดือน</option>}
          {data.months.map((mm) => <option key={mm} value={mm}>{label(mm)}</option>)}
        </select>
        <select aria-label="ตั้งแต่วันที่" value={from} onChange={(e) => setFrom(e.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm">
          <option value="">ตั้งแต่วันแรก</option>{dayKeys.map((d) => <option key={d} value={d}>{displayDay(d)}</option>)}
        </select>
        <span className="text-sm text-muted-foreground">ถึง</span>
        <select aria-label="ถึงวันที่" value={to} onChange={(e) => setTo(e.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm">
          <option value="">ถึงวันสุดท้าย</option>{dayKeys.map((d) => <option key={d} value={d}>{displayDay(d)}</option>)}
        </select>
        {ranged && <Button variant="ghost" className="h-10" onClick={() => { setFrom(""); setTo(""); }}>ทั้งเดือน</Button>}
        <Button variant={cmp ? "default" : "outline"} className="h-10" disabled={!data.month} onClick={toggleCmp}>เปรียบเทียบช่วง</Button>
        <Button variant="outline" className="h-10" disabled={exporting || !data.month} onClick={exportData}>{exporting ? <Loader2 className="animate-spin" /> : <Download />}ดาวน์โหลด Excel</Button>
      </div>
    </header>
    <div className="mb-5 flex flex-wrap items-center gap-3">
      <label htmlFor="monthly-account" className="text-sm text-muted-foreground">บัญชี</label>
      <select id="monthly-account" value={selected} onChange={(e) => { setAccount(e.target.value); setSearch(""); }} className="h-10 w-full max-w-md min-w-0 rounded-md border border-input bg-card px-3 text-sm">
        <option value="">ทุกบัญชี</option>{data.accounts.map((a) => <option key={a.name} value={a.name}>{a.name}</option>)}
      </select>
    </div>
    <section aria-label="ยอดรวมแต่ละหมวดหมู่" className="mb-6 grid grid-cols-2 gap-x-6 gap-y-4 border-y border-border py-5 lg:grid-cols-4">
      {columns.map(([k, l]) => {
        const v = !selected && k === "deposit" ? mergedDep : !selected && k === "withdraw" ? mergedWd : totals[k];
        return <div key={k} className="min-w-0"><p className="text-xs text-muted-foreground">{mergedLabel(k, l, !selected)}</p><p className={`mt-1 break-words font-mono text-xl ${amtTone(v)}`}>{fmtBaht(v)}<span className="ml-1 text-xs text-muted-foreground">฿</span></p>{!selected && k === "withdraw" && cutTotal > 0 && <p className="text-xs text-success">รวมตัดเครดิต +{fmtBaht(cutTotal)} ฿</p>}</div>;
      })}
      {!selected && <div className="min-w-0"><p className="text-xs text-muted-foreground">ผลกำไร (ฝากรวม − ถอนรวม)</p><p className={`mt-1 break-words font-mono text-xl font-semibold ${amtTone(profit)}`}>{fmtBaht(profit)}<span className="ml-1 text-xs text-muted-foreground">฿</span></p></div>}
    </section>
    {cmp && (() => {
      const a = rangeSum(cmpA[0], cmpA[1]), b = rangeSum(cmpB[0], cmpB[1]);
      const sel = (v: [string, string], set: (x: [string, string]) => void, lbl: string) => (
        <span className="flex items-center gap-1">
          <span className="text-sm text-muted-foreground">{lbl}</span>
          <select aria-label={`${lbl} ตั้งแต่วันที่`} value={v[0]} onChange={(e) => set([e.target.value, v[1]])} className="h-9 rounded-md border border-input bg-card px-2 text-sm"><option value="">ตั้งแต่วันแรก</option>{dayKeys.map((d) => <option key={d} value={d}>{displayDay(d)}</option>)}</select>
          <select aria-label={`${lbl} ถึงวันที่`} value={v[1]} onChange={(e) => set([v[0], e.target.value])} className="h-9 rounded-md border border-input bg-card px-2 text-sm"><option value="">ถึงวันสุดท้าย</option>{dayKeys.map((d) => <option key={d} value={d}>{displayDay(d)}</option>)}</select>
        </span>
      );
      const rows: [string, number, number, boolean][] = [
        ["ฝาก (รวมฝากลอย)", a.dep, b.dep, false],
        ["ถอน (รวมตัดเครดิต)", a.wd, b.wd, false],
        ["ผลกำไร", a.profit, b.profit, false],
        ["สุทธิรายการเงิน", a.net, b.net, false],
      ];
      const cell = (v: number, neg: boolean) => `${neg ? "−" : ""}${fmtBaht(neg ? Math.abs(v) : v)}`;
      return (
        <section aria-label="เปรียบเทียบช่วงวันที่" className="mb-6 rounded-2xl border border-border bg-card p-4">
          <div className="mb-3 flex flex-wrap items-center gap-3">{sel(cmpA, setCmpA, "ช่วง A")}{sel(cmpB, setCmpB, "ช่วง B")}</div>
          <p className="mb-2 text-xs text-muted-foreground">ช่วง A {cmpA[0] ? displayDay(cmpA[0]) : displayDay(dayKeys[0] ?? "")}–{cmpA[1] ? displayDay(cmpA[1]) : displayDay(dayKeys[dayKeys.length - 1] ?? "")} ({a.days} วัน) · ช่วง B {cmpB[0] ? displayDay(cmpB[0]) : displayDay(dayKeys[0] ?? "")}–{cmpB[1] ? displayDay(cmpB[1]) : displayDay(dayKeys[dayKeys.length - 1] ?? "")} ({b.days} วัน) · คำนวณจากทุกบัญชี · ผลต่าง = ช่วง B − ช่วง A</p>
          <div className="overflow-x-auto">
            <table className="w-full max-w-2xl text-sm">
              <thead><tr className="text-xs text-muted-foreground"><th className="py-2 text-left">ยอด</th><th className="text-right">ช่วง A</th><th className="text-right">ช่วง B</th><th className="text-right">ผลต่าง (B − A)</th></tr></thead>
              <tbody>{rows.map(([l, va, vb, neg]) => {
                const da = neg ? -Math.abs(va) : va, db = neg ? -Math.abs(vb) : vb;
                const diff = Math.round((db - da) * 100) / 100;
                return <tr key={l} className="border-t border-border"><td className="py-2">{l}</td><td className={`text-right font-mono ${amtTone(da)}`}>{cell(da, neg)}</td><td className={`text-right font-mono ${amtTone(db)}`}>{cell(db, neg)}</td><td className={`text-right font-mono font-semibold ${amtTone(diff)}`}>{cell(diff, neg)}</td></tr>;
              })}</tbody>
            </table>
          </div>
        </section>
      );
    })()}
    {!selected && floatDays.length > 0 && <div className="mb-6 rounded-md border border-border p-3 text-sm"><p className="mb-2 text-xs text-muted-foreground">ฝากลอยรายวัน (รวมในยอดฝากด้านบนแล้ว)</p><div className="flex flex-wrap gap-x-5 gap-y-1">{floatDays.map((f) => <span key={f.day} className={`font-mono ${amtTone(f.total)}`}>{displayDay(f.day)}: +{fmtBaht(f.total)}</span>)}</div></div>}
    {!selected && cutDays.length > 0 && <div className="mb-6 rounded-md border border-border p-3 text-sm"><p className="mb-2 text-xs text-muted-foreground">ตัดเครดิตรายวัน (รวมในยอดถอนด้านบนแล้ว)</p><div className="flex flex-wrap gap-x-5 gap-y-1">{cutDays.map((f) => <span key={f.day} className="font-mono text-success">{displayDay(f.day)}: +{fmtBaht(f.total)}</span>)}</div></div>}
    <p className="mb-4 text-xs leading-relaxed text-muted-foreground">ฝากรวมฝากลอย · ถอนรวมตัดเครดิต · ผลกำไร = ฝากรวม − ถอนรวม (เฉพาะมุมมองทุกบัญชี) · สุทธิรายการเงิน = รับเงิน − ย้ายเงิน − กดเงิน − ค่าธรรมเนียม (ตามสรุปเดิม ไม่ใช่ยอดคงเหลือปลายเดือน) · รายการเงินนับเฉพาะสถานะสำเร็จ</p>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <div role="tablist" aria-label="รูปแบบสรุป" className="flex gap-1 rounded-md bg-secondary p-1">
        {([["acc", "รายบัญชี"], ["category", "หมวดหมู่"], ["day", "รายวัน"]] as const).map(([k, l]) => <Button key={k} role="tab" aria-selected={tab === k} variant={tab === k ? "default" : "ghost"} onClick={() => setTab(k)}>{l}</Button>)}
      </div>
      {tab === "acc" && <input aria-label="ค้นหาบัญชี" placeholder="ค้นหาชื่อ / ธนาคาร / เลขบัญชี" value={search} onChange={(e) => setSearch(e.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm sm:w-72" />}
    </div>
    <section role="tabpanel" aria-label={tab === "acc" ? "สรุปรายบัญชี" : tab === "day" ? "สรุปรายวัน" : "สรุปหมวดหมู่"}>
      {tab === "category" ? <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-border text-xs text-muted-foreground"><th className="py-3 text-left">หมวดหมู่</th><th className="text-right">ยอดรวม (บาท)</th><th className="text-right">บัญชีที่มียอด</th></tr></thead><tbody>{columns.map(([k, l]) => { const v = mergeKey(k, totals[k], floatAdd, cutAdd); return <tr key={k} className="border-b border-border"><td className="py-3">{mergedLabel(k, l, !selected)}</td><td className={`text-right font-mono ${amtTone(v)}`}>{fmtBaht(v)}</td><td className="text-right font-mono text-muted-foreground">{accounts.filter((a) => a[k] !== 0).length}</td></tr>; })}{!selected && <tr className="border-b border-border font-semibold"><td className="py-3">ผลกำไร (ฝากรวม − ถอนรวม)</td><td className={`text-right font-mono ${amtTone(profit)}`}>{fmtBaht(profit)}</td><td /></tr>}</tbody></table></div> : <SummaryTable rows={tab === "acc" ? visibleAccounts.map((a) => ({ ...a, title: a.name })) : days.map((d) => ({ ...d, title: displayDay(d.day) }))} label={tab === "acc" ? "บัญชี" : "วัน"} extra={tab === "day" && !selected ? extra : undefined} />}
    </section>
  </div>;
}

function SummaryTable({ rows, label, extra }: { rows: (Amounts & { title: string; count: number; day?: string })[]; label: string; extra?: Map<string, { float: number; cut: number }> | undefined }) {
  const totals = totalAmounts(rows);
  const ex = (r: { day?: string }) => extra?.get(r.day ?? "") ?? { float: 0, cut: 0 };
  const merged = (r: Amounts & { day?: string }, k: (typeof columns)[number][0]) => mergeKey(k, r[k], ex(r).float, ex(r).cut);
  const profitOf = (r: Amounts & { day?: string }) => Math.round((r.deposit + ex(r).float - (r.withdraw + ex(r).cut)) * 100) / 100;
  const sumF = rows.reduce((n, r) => n + ex(r).float, 0), sumC = rows.reduce((n, r) => n + ex(r).cut, 0);
  const totProfit = Math.round((totals.deposit + sumF - (totals.withdraw + sumC)) * 100) / 100;
  const tone = (v: number) => amtTone(v);
  return <div className="overflow-x-auto"><table className="w-full min-w-[1120px] text-sm"><thead className="text-xs text-muted-foreground"><tr className="border-b border-border"><th className="min-w-52 whitespace-nowrap py-3 pr-5 text-left">{label}</th>{columns.map(([k, l]) => <th key={k} className="whitespace-nowrap px-3 text-right">{mergedLabel(k, l, !!extra)}</th>)}<th className="whitespace-nowrap px-3 text-right">ผลกำไร</th><th className="px-3 text-right">รายการเงิน</th></tr></thead><tbody>{rows.map((r) => <tr key={r.title} className="border-b border-border hover:bg-accent/30"><td className="whitespace-nowrap py-3 pr-5 text-[calc((0.875rem+4pt)*var(--font-scale,1))]">{r.title}</td>{columns.map(([k]) => <td key={k} className={`px-3 text-right font-mono ${tone(merged(r, k))}`}>{fmtBaht(merged(r, k))}</td>)}<td className={`px-3 text-right font-mono font-semibold ${tone(profitOf(r))}`}>{fmtBaht(profitOf(r))}</td><td className="px-3 text-right font-mono text-muted-foreground">{r.count}</td></tr>)}{!rows.length && <tr><td colSpan={11} className="py-10 text-center text-muted-foreground">ไม่มีข้อมูลที่ตรงกับการเลือก</td></tr>}</tbody>{rows.length > 0 && <tfoot><tr className="border-t-2 border-border bg-secondary/40 font-semibold"><td className="py-3 pr-5">รวม</td>{columns.map(([k]) => { const v = k === "deposit" ? totals.deposit + sumF : k === "withdraw" ? totals.withdraw + sumC : totals[k]; return <td key={k} className={`px-3 text-right font-mono ${tone(v)}`}>{fmtBaht(v)}</td>; })}<td className={`px-3 text-right font-mono font-semibold ${tone(totProfit)}`}>{fmtBaht(totProfit)}</td><td className="px-3 text-right font-mono">{rows.reduce((n, r) => n + r.count, 0)}</td></tr></tfoot>}</table></div>;
}

async function exportXlsx(month: string, account: string, accounts: Monthly["accounts"], days: (Amounts & { day: string; count: number })[], totals: Amounts, ext: { extra: Map<string, { float: number; cut: number }>; floatTotal: number; cutTotal: number } | null) {
  const X = await import("xlsx");
  const wb = X.utils.book_new();
  const headers = columns.map(([, l]) => l);
  const values = (r: Amounts) => columns.map(([k]) => r[k]);
  const profitOf = (dep: number, wd: number, float: number, cut: number) => Math.round((dep + float - (wd + cut)) * 100) / 100;
  const acc = X.utils.aoa_to_sheet([["บัญชี", ...headers, "ผลกำไร", "รายการเงิน"], ...accounts.map((a) => [a.name, ...values(a), profitOf(a.deposit, a.withdraw, 0, 0), a.count]), ["รวม", ...values(totals), profitOf(totals.deposit, totals.withdraw, 0, 0), accounts.reduce((n, a) => n + a.count, 0)]]);
  const e = (day: string) => ext?.extra.get(day) ?? { float: 0, cut: 0 };
  const daily = X.utils.aoa_to_sheet(ext
    ? [["วัน", ...headers.map((h, i) => (i === 0 ? "ฝาก (รวมฝากลอย)" : i === 1 ? "ถอน (รวมตัดเครดิต)" : h)), "ผลกำไร", "รายการเงิน"], ...days.map((d) => { const x = e(d.day); return [displayDay(d.day), ...columns.map(([k]) => mergeKey(k, d[k], x.float, x.cut)), profitOf(d.deposit, d.withdraw, x.float, x.cut), d.count]; })]
    : [["วัน", ...headers, "ผลกำไร", "รายการเงิน"], ...days.map((d) => [displayDay(d.day), ...values(d), profitOf(d.deposit, d.withdraw, 0, 0), d.count])]);
  const categories = X.utils.aoa_to_sheet([["หมวดหมู่", "ยอดรวม (บาท)", "บัญชีที่มียอด"], ...columns.map(([k, l]) => [mergedLabel(k, l, !!ext), mergeKey(k, totals[k], ext?.floatTotal ?? 0, ext?.cutTotal ?? 0), accounts.filter((a) => a[k] !== 0).length]), ...(ext ? [["ผลกำไร (ฝากรวม − ถอนรวม)", profitOf(totals.deposit, totals.withdraw, ext.floatTotal, ext.cutTotal), ""]] : []), [], ["สุทธิรายการเงิน", "รับเงิน − ย้ายเงิน − กดเงิน − ค่าธรรมเนียม; ไม่ใช่ยอดคงเหลือปลายเดือน"], ["ผลกำไร", "ฝากรวมฝากลอย − ถอนรวมตัดเครดิต"], ["ขอบเขต", account || "ทุกบัญชี"], ["รายการเงิน", "นับเฉพาะสถานะสำเร็จ; ฝาก ถอน ค่าคงค้างแสดงแยกจากสุทธิ"]]);
  acc["!cols"] = [{ wch: 45 }, ...Array(10).fill({ wch: 19 })];
  daily["!cols"] = [{ wch: 16 }, ...Array(10).fill({ wch: 19 })];
  categories["!cols"] = [{ wch: 24 }, { wch: 85 }, { wch: 18 }];
  X.utils.book_append_sheet(wb, acc, "รายบัญชี"); X.utils.book_append_sheet(wb, categories, "หมวดหมู่"); X.utils.book_append_sheet(wb, daily, "รายวัน");
  X.writeFile(wb, `สรุป-${month}${account ? "-รายบัญชี" : ""}.xlsx`);
}
