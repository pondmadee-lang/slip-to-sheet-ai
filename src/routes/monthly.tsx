import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { lazy, Suspense, useEffect, useState } from "react";
import { z } from "zod";
import { Download, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { getMonthly } from "@/lib/admin.functions";
import { amtTone, fmtBaht, dg } from "@/lib/ledger";
import { Nav } from "@/components/Nav";
import { PageSticker } from "@/components/PageSticker";
import { CountUp } from "@/components/CountUp";
import { Button } from "@/components/ui/button";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import { GlassPick } from "@/components/GlassPick";
import { formatMonthlyAmount } from "@/lib/monthly-display";
import { monthlyReport, totalReport, type ReportAmounts, type ReportDay } from "@/lib/monthly-report";

const MonthlyChart = lazy(() => import("@/components/MonthlyChart"));
const monthQuery = (month: string) => queryOptions({ queryKey: ["monthly", month], queryFn: () => getMonthly({ data: { month } }), staleTime: Infinity, retry: false });
const MONTHS = ["", "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const monthLabel = (mm: string) => `${MONTHS[Number(mm.slice(0, 2))] ?? mm} 25${mm.slice(2)}`;
const displayDay = (day: string) => dg(day).replace(/^(\d\d)(\d\d)(\d\d)$/, "$1/$2/$3");
const moneyColumns = [["deposit", "ฝากรวมฝากลอย SOS"], ["withdraw", "ถอนรวมตัดเครดิต"], ["profit", "ผลกำไร"]] as const;
const chargeColumns = [["charges", "ค่าธรรมเนียม + ค่าคงค้าง"]] as const;
const cashColumns = [["cash", "กดเงินสด"]] as const;
const netColumns = [["net", "ยอดสุทธิ"]] as const;
type ReportColumn = readonly [keyof ReportAmounts, string];

export const Route = createFileRoute("/monthly")({
  validateSearch: z.object({ m: z.string().regex(/^\d{4}$/).optional() }),
  loaderDeps: ({ search }) => ({ m: search.m ?? "" }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(monthQuery(deps.m)),
  head: () => ({ meta: [
    { title: "สรุปฝากถอน ค่าคงค้าง และกดเงินสดรายเดือน — ตารางเทพ" },
    { name: "description", content: "สรุปรายวันและทั้งเดือน: ฝากรวมฝากลอย SOS ถอนรวมตัดเครดิต ผลกำไร ค่าธรรมเนียมรวมค่าคงค้าง และกดเงินสด" },
    { property: "og:title", content: "สรุปรายเดือนสามกลุ่มยอด — ตารางเทพ" },
    { property: "og:description", content: "ยอดฝากถอนและผลกำไร ค่าธรรมเนียมรวมค่าคงค้าง และกดเงินสด แสดงรายวันและรวมทั้งเดือน" },
    { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
  ] }),
  component: MonthlyPage,
});

function MonthlyPage() {
  const { m } = Route.useSearch();
  const { data, refetch, isFetching } = useSuspenseQuery(monthQuery(m ?? ""));
  const navigate = useNavigate({ from: "/monthly" });
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [view, setView] = useState<"month" | "day">("month");
  const [day, setDay] = useState("");
  const [exporting, setExporting] = useState(false);
  const report = monthlyReport(data.days, data.floating ?? [], data.creditCut ?? []);
  const dayKeys = report.rows.map((r) => r.day);
  const di = day && dayKeys.includes(day) ? dayKeys.indexOf(day) : dayKeys.length - 1;
  const fi = view === "day" ? di : Math.max(0, dayKeys.indexOf(from));
  const ti = view === "day" ? di : to && dayKeys.includes(to) ? dayKeys.indexOf(to) : dayKeys.length - 1;
  const rows = di < 0 ? [] : report.rows.slice(Math.min(fi, ti), Math.max(fi, ti) + 1);
  const ranged = view === "day" || Boolean(from || to);
  const selectedTotal = totalReport(rows);
  const exportData = async () => {
    setExporting(true);
    try { await exportReport(data.month, report.total, rows, selectedTotal); }
    catch { toast.error("ดาวน์โหลดไม่สำเร็จ กรุณาลองใหม่"); }
    finally { setExporting(false); }
  };

  return <div className="w-full px-4 pb-16 pt-6 sm:px-6">
    <Nav />
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <div className="flex items-center gap-3"><h1 className="font-display text-3xl font-bold fx-laser" data-text="สรุปรายเดือน">สรุปรายเดือน</h1><PageSticker name="money" className="-rotate-6" /></div>
        <p className="mt-1 text-sm text-muted-foreground">{data.month ? monthLabel(data.month) : "ยังไม่มีข้อมูลรายเดือน"} · {report.rows.length} วัน</p>
      </div>
      <div className="flex max-w-full flex-wrap items-center gap-2">
        <GlassPick label="เดือน" value={data.month} onChange={(m) => { setFrom(""); setTo(""); void navigate({ search: { m } }); }} className="!w-48" options={data.months.length ? data.months.map((mm) => ({ value: mm, label: monthLabel(mm) })) : [{ value: "", label: "ไม่มีเดือน" }]} />
        <Button variant="outline" size="icon" aria-label="อัปเดตยอดจากชีต" title="อัปเดตยอดจากชีต" disabled={isFetching || !data.month} onClick={() => void refetch()}><RefreshCw className={isFetching ? "animate-spin" : ""} /></Button>
        <Button variant="outline" disabled={exporting || !data.month} onClick={exportData}>{exporting ? <Loader2 className="animate-spin" /> : <Download />}ดาวน์โหลด Excel</Button>
      </div>
    </header>

    <div className="mb-7 flex flex-wrap items-center gap-2 border-b border-border pb-5">
      <GlassTabs aria-label="มุมมอง" size="lg" className="mr-2" highlightClassName="bg-white/15" value={view} onValueChange={setView} options={[{ value: "month", label: "ทั้งเดือน" }, { value: "day", label: "รายวัน" }] as const} />
      {view === "month" ? <>
        <span className="text-sm text-muted-foreground">ช่วงวัน</span>
        <GlassPick label="ตั้งแต่วันที่" value={from} onChange={setFrom} className="!w-52" options={[{ value: "", label: "ตั้งแต่วันแรก" }, ...dayKeys.map((d) => ({ value: d, label: displayDay(d) }))]} />
        <span className="text-sm text-muted-foreground">ถึง</span>
        <GlassPick label="ถึงวันที่" value={to} onChange={setTo} className="!w-52" options={[{ value: "", label: "ถึงวันสุดท้าย" }, ...dayKeys.map((d) => ({ value: d, label: displayDay(d) }))]} />
        {(from || to) && <Button variant="ghost" onClick={() => { setFrom(""); setTo(""); }}>ทั้งเดือน</Button>}
      </> : <>
        <Button variant="outline" size="icon" aria-label="วันก่อนหน้า" disabled={di <= 0} onClick={() => setDay(dayKeys[di - 1] ?? "")}>‹</Button>
        <GlassPick label="เลือกวัน" value={dayKeys[di] ?? ""} onChange={setDay} className="!w-52" options={dayKeys.map((d) => ({ value: d, label: displayDay(d) }))} />
        <Button variant="outline" size="icon" aria-label="วันถัดไป" disabled={di >= dayKeys.length - 1} onClick={() => setDay(dayKeys[di + 1] ?? "")}>›</Button>
      </>}
    </div>

    <section aria-label="ฝาก ถอน และผลกำไร" className="mb-10">
      <SectionTitle number="01" title="ฝาก · ถอน · ผลกำไร" />
      <div className="grid gap-5 border-y border-border py-5 md:grid-cols-3">
        <Metric label="ฝากรวมฝากลอย SOS" value={report.total.deposit} note={`รายการฝาก ${fmtBaht(report.total.deposit - report.total.floating)} + ฝากลอย SOS ${fmtBaht(report.total.floating)} ฿`} />
        <Metric label="ถอนรวมตัดเครดิต" value={report.total.withdraw} note={`รายการถอน ${fmtBaht(Math.abs(report.total.withdraw) - report.total.creditCut)} + ตัดเครดิต ${fmtBaht(report.total.creditCut)} ฿`} />
        <Metric label="ผลกำไร" value={report.total.profit} prominent note="ฝากรวม − ถอนรวม" />
      </div>
      {rows.length > 0 && <ChartSlot rows={rows} />}
      <ReportTable rows={rows} total={selectedTotal} columns={moneyColumns} ranged={ranged} label="ฝากถอนและผลกำไรรายวัน" />
    </section>

    <section aria-label="ค่าธรรมเนียมรวมค่าคงค้าง" className="mb-10">
      <SectionTitle number="02" title="ค่าธรรมเนียม + ค่าคงค้าง" />
      <div className="border-y border-border py-5"><Metric label="ค่าธรรมเนียมรวมค่าคงค้าง" value={report.total.charges} note={`ค่าธรรมเนียม ${formatMonthlyAmount(report.total.fee)} + ค่าคงค้าง (${formatMonthlyAmount(report.total.pending)}) ฿`} /></div>
      <ReportTable rows={rows} total={selectedTotal} columns={chargeColumns} ranged={ranged} label="ค่าธรรมเนียมรวมค่าคงค้างรายวัน" />
    </section>

    <section aria-label="กดเงินสด">
      <SectionTitle number="03" title="กดเงินสด" />
      <div className="border-y border-border py-5"><Metric label="กดเงินสด" value={report.total.cash} /></div>
      <ReportTable rows={rows} total={selectedTotal} columns={cashColumns} ranged={ranged} label="กดเงินสดรายวัน" />
    </section>

    <section aria-label="ยอดสุทธิ">
      <SectionTitle number="04" title="ยอดสุทธิ" />
      <div className="border-y border-border py-5"><Metric label="ยอดสุทธิ" value={report.total.net} prominent note="ผลกำไร + ค่าธรรมเนียมรวมค่าคงค้าง + กดเงินสด" /></div>
      <ReportTable rows={rows} total={selectedTotal} columns={netColumns} ranged={ranged} label="ยอดสุทธิรายวัน" />
    </section>
  </div>;
}

function ChartSlot({ rows }: { rows: ReportDay[] }) {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready ? <Suspense fallback={<div className="mt-5 h-64" />}><MonthlyChart rows={rows} /></Suspense> : <div className="mt-5 h-64" />;
}
function SectionTitle({ number, title }: { number: string; title: string }) {
  return <h2 className="mb-4 flex items-start gap-3 font-display text-xl font-bold"><span className="font-mono text-sm text-primary-soft">{number}</span><span className="min-w-0">{title}</span></h2>;
}
function Metric({ label, value, note, prominent = false }: { label: string; value: number; note?: string; prominent?: boolean }) {
  return <div className="min-w-0"><p className="text-sm text-muted-foreground">{label} · รวมทั้งเดือน</p><p className={`mt-2 break-all font-mono font-semibold ${prominent ? "text-3xl" : "text-2xl"} ${amtTone(value)}`}><CountUp value={value} format={formatMonthlyAmount} /><span className="ml-2 text-sm text-muted-foreground">฿</span></p>{note && <p className="mt-2 break-words text-xs text-muted-foreground">{note}</p>}</div>;
}
function ReportTable({ rows, total, columns, ranged, label }: { rows: ReportDay[]; total: ReportAmounts; columns: readonly ReportColumn[]; ranged: boolean; label: string }) {
  return <div className="mt-4 overflow-x-auto"><table aria-label={label} className={`w-full text-sm ${columns.length > 1 ? "min-w-[780px]" : "min-w-[380px]"}`}>
    <thead><tr className="border-b border-border text-xs text-muted-foreground"><th className="whitespace-nowrap py-3 pr-4 text-left">วันที่</th>{columns.map(([key, title]) => <th key={key} className="px-3 py-3 text-right">{title} (บาท)</th>)}</tr></thead>
    <tbody>{rows.map((r) => <tr key={r.day} className="border-b border-border hover:bg-accent/30"><td className="whitespace-nowrap py-3 pr-4 font-mono">{displayDay(r.day)}</td>{columns.map(([key]) => <td key={key} className={`whitespace-nowrap px-3 py-3 text-right font-mono ${key === "profit" ? "font-semibold" : ""} ${amtTone(r[key])}`}>{formatMonthlyAmount(r[key])}</td>)}</tr>)}{!rows.length && <tr><td colSpan={columns.length + 1} className="py-8 text-center text-muted-foreground">ไม่มีข้อมูลในช่วงนี้</td></tr>}</tbody>
    {rows.length > 0 && <tfoot><tr className="border-t-2 border-border bg-secondary/40 font-semibold"><th className="whitespace-nowrap py-4 pr-4 text-left">{ranged ? "รวมช่วงที่เลือก" : "รวมทั้งเดือน"}</th>{columns.map(([key]) => <td key={key} className={`whitespace-nowrap px-3 py-4 text-right font-mono ${amtTone(total[key])}`}>{formatMonthlyAmount(total[key])}</td>)}</tr></tfoot>}
  </table></div>;
}

async function exportReport(month: string, total: ReportAmounts, rows: ReportDay[], selected: ReportAmounts) {
  const X = await import("xlsx");
  const wb = X.utils.book_new();
  const columns = [...moneyColumns, ...chargeColumns, ...cashColumns];
  const values = (r: ReportAmounts) => columns.map(([key]) => r[key]);
  const monthly = X.utils.aoa_to_sheet([["เดือน", ...columns.map(([, title]) => title)], [monthLabel(month), ...values(total)]]);
  const daily = X.utils.aoa_to_sheet([["วันที่", ...columns.map(([, title]) => title)], ...rows.map((r) => [displayDay(r.day), ...values(r)]), ["รวมวันที่แสดง", ...values(selected)]]);
  monthly["!cols"] = daily["!cols"] = [{ wch: 20 }, ...columns.map(() => ({ wch: 30 }))];
  X.utils.book_append_sheet(wb, monthly, "รวมทั้งเดือน");
  X.utils.book_append_sheet(wb, daily, "รายวัน");
  X.writeFile(wb, `สรุป-${month}.xlsx`);
}
