import { transactionSnapshot } from "@/lib/transaction-snapshot";
import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Suspense, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, ChevronsLeft, ChevronsRight, Loader2, Pencil, RefreshCw, Search, Trash2, AlertTriangle, Download } from "lucide-react";
import { addNextDay, clearDepWd, getDaySummary, deleteTx, updateTx, writeFloatingImport } from "@/lib/admin.functions";
import { LedgerWordmark, PageSticker } from "@/components/PageSticker";
import { checkToday } from "@/lib/checks";
import { combinedSummary } from "@/lib/summary-extras";
import { Nav } from "@/components/Nav";
import { ReceivedAudit } from "@/components/ReceivedAudit";
import { AccountTotalsEditor } from "@/components/AccountTotalsEditor";
import { CarryButton } from "@/components/CarryButton";
import { DepWdImport } from "@/components/DepWdImport";
import { bankClass } from "@/lib/bankStyle";
import { Button } from "@/components/ui/button";
import type { SlipHistory } from "@/lib/daily-review";
import { getDashboard, getSlipReview, retryUnreadSlips } from "@/lib/slip.functions";
import { amtOf, amtTone, fmtBaht, matchesSlipQuery, toNum, type LedgerTx, type MasterAccount } from "@/lib/ledger";

const dashQuery = (tab = "") => queryOptions({ queryKey: ["dashboard", tab], queryFn: () => getDashboard({ data: { tab } }), staleTime: Infinity, retry: false });

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "ตารางเทพ — ภาพรวมบัญชีวันนี้" },
      { name: "description", content: "ตารางบัญชีตามยอดในชีตและตรวจรายการสลิปรายวันของตารางเทพ" },
      { property: "og:title", content: "ตารางเทพ — ภาพรวมบัญชีวันนี้" },
      { property: "og:description", content: "ยอดบัญชีและรายการวันนี้จากตารางเทพ" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(dashQuery()),
  component: Page,
  errorComponent: ({ error }) => (
    <div className="mx-auto max-w-lg p-10 text-center">
      <AlertTriangle className="mx-auto mb-3 text-destructive" />
      <p className="font-display text-lg">โหลดข้อมูลจากชีตไม่สำเร็จ</p>
      <p className="mt-2 text-sm text-muted-foreground">{(error as Error).message}</p>
    </div>
  ),
});

function useOperator() {
  const [name, setName] = useState("บอท");
  useEffect(() => {
    const v = localStorage.getItem("operator");
    if (v) setName(v);
  }, []);
  return [name, (v: string) => { setName(v); localStorage.setItem("operator", v); }] as const;
}

function Page() {
  const [view, setView] = useState("");
  const { data } = useSuspenseQuery(dashQuery(view));
  const qc = useQueryClient();
  const [operator, setOperator] = useOperator();
  const refresh = () => (qc.invalidateQueries({ queryKey: ["dashboard"] }), qc.invalidateQueries({ queryKey: ["daySummary"] }));

  return (
    <div className="mx-auto w-full px-4 pb-16 pt-6 sm:px-6">
      <Nav />
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-4 py-2 sm:gap-6">
            <div className="min-w-0">
              <LedgerWordmark />
            </div>
            <PageSticker name="money" compact className="sticker-float -rotate-6" />
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1 align-middle">
              <Button variant="outline" aria-label="วันก่อนหน้า" disabled={data.tabs.indexOf(data.today) <= 0} onClick={() => setView(data.tabs[data.tabs.indexOf(data.today) - 1] ?? "")} className="grid h-7 w-7 p-0 place-items-center rounded-md border border-border bg-card hover:bg-accent disabled:opacity-40"><ChevronsLeft size={16} /></Button>
              <select value={data.today} onChange={(e) => setView(e.target.value)} className="h-7 rounded-md border border-input bg-card px-2 font-mono text-sm text-foreground">
                {data.tabs.includes(data.today) ? null : <option value={data.today}>{data.today}</option>}
                {data.tabs.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <Button variant="outline" aria-label="วันถัดไป" disabled={data.tabs.indexOf(data.today) < 0 || data.tabs.indexOf(data.today) >= data.tabs.length - 1} onClick={() => setView(data.tabs[data.tabs.indexOf(data.today) + 1] ?? "")} className="grid h-7 w-7 p-0 place-items-center rounded-md border border-border bg-card hover:bg-accent disabled:opacity-40"><ChevronsRight size={16} /></Button>
              {data.today !== data.realToday && <Button variant="outline" onClick={() => setView("")} className="ml-1 rounded-full bg-primary/15 px-2 py-0.5 text-xs text-primary-soft">กลับวันนี้</Button>}
            </span>
            {!data.hasToday && <span className="ml-2 rounded-full bg-secondary px-2 py-0.5 text-xs">ยังไม่มี — จะสร้างจาก ต้นฉบับ เมื่อบันทึกครั้งแรก</span>}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-muted-foreground">ผู้ทำรายการ</label>
          <input value={operator} onChange={(e) => setOperator(e.target.value)} className="h-9 w-28 rounded-lg border border-input bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-ring" />
          {data.hasToday && <><CarryButton key={`carry:${data.today}`} tab={data.today} onDone={refresh} /><DepWdImport key={`import:${data.today}`} accounts={data.accounts} tabs={[data.today]} today={data.today} onDone={refresh} /></>}
          <ClearDepWd tab={data.today} />
          <Suspense fallback={null}><DailyExport tab={data.today} /></Suspense>
          <NextDayButton />
          <Button variant="outline" onClick={refresh} className="grid h-9 w-9 p-0 place-items-center rounded-lg border border-border bg-card hover:bg-accent" aria-label="รีเฟรช"><RefreshCw size={16} /></Button>
        </div>
      </header>

      <Suspense fallback={null}><DaySummary tab={data.today} /></Suspense>
      <Suspense fallback={null}><Checks tab={data.today} accounts={data.accounts} items={data.transactions} /></Suspense>
      <ReceivedAudit tabs={data.tabs} current={data.today} />
      <Transactions key={data.today} tab={data.today} items={data.transactions} accounts={data.accounts} onDone={refresh} />
      <SlipFailures tab={data.today} />
      <div className="mt-8 flex justify-end py-2 pr-4"><PageSticker name="shark" compact className="sticker-float sticker-float-delayed rotate-6" /></div>
    </div>
  );
}

function Panel({ title, icon, children, right }: { title: string; icon: React.ReactNode; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="py-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><span className="text-primary-soft">{icon}</span>{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

function Checks({ tab, accounts, items }: { tab: string; accounts: MasterAccount[]; items: LedgerTx[] }) {
  const { data: daily } = useSuspenseQuery(dailyQuery(tab));
  const formulaWarnings = daily.rows.flatMap((r) => r.values.flatMap((v, i) => /^#(?:REF!|VALUE!|DIV\/0!|N\/A|NAME\?|ERROR!|NUM!|SPILL!)/.test(v) ? [{ level: "error" as const, text: `สูตร ${daily.headers[i]?.column}${r.row}: ${v}` }] : []));
  const w = [...formulaWarnings, ...checkToday(accounts, items)];
  if (!w.length) return <p className="mb-6 flex items-center gap-2 rounded-2xl border border-success/40 bg-success/10 p-3 text-sm text-success"><Check size={16} />ตรวจแล้ว ไม่พบรายการที่ต้องตรวจเพิ่มเติม</p>;
  return (
    <section className="mb-6 rounded-2xl border border-destructive/40 bg-destructive/10 p-4">
      <h2 className="mb-2 flex items-center gap-2 font-display font-semibold text-destructive"><AlertTriangle size={16} />พบ {w.length} จุดที่ควรตรวจ</h2>
      <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">{w.map((x, i) => <li key={i} className={x.level === "error" ? "text-destructive" : "text-foreground"}>• {x.text}</li>)}</ul>
    </section>
  );
}

function Transactions({ tab, items, accounts, onDone }: { tab: string; items: LedgerTx[]; accounts: MasterAccount[]; onDone: () => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [edit, setEdit] = useState<number | null>(null);
  const shown = useMemo(() => items.filter((t) => matchesSlipQuery(t, q)), [items, q]);
  const del = useServerFn(deleteTx);
  const remove = async (t: LedgerTx) => {
    if (!window.confirm(`ลบรายการแถว ${t.row} (${t.time} ${t.from}${t.to ? " → " + t.to : ""} ${t.out})?`)) return;
    try { await del({ data: { row: t.row, tab, expect: transactionSnapshot(t) } }); toast.success(`ลบรายการแถว ${t.row} แล้ว`); onDone(); } catch (e: any) { toast.error(e.message); }
  };
  return (
    <Panel title={`รายการ ${tab}`} icon={<Check size={18} />} right={
      <div className="flex flex-wrap items-center justify-end gap-2">
        <label className="flex items-center gap-2 rounded-lg border border-input bg-card px-2">
          <Search size={14} className="text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="เลขอ้างอิง ยอด บัญชี เวลา หรือแถว" aria-label="ค้นหารายการ" className="h-8 w-64 bg-transparent text-sm outline-none placeholder:text-muted-foreground" />
        </label>
        <span className="text-xs text-muted-foreground">{shown.length} จาก {items.length} รายการ</span>
      </div>
    }>
      <datalist id="acc">{accounts.map((a) => <option key={a.row} value={a.name} />)}</datalist>
      {items.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">ยังไม่มีรายการวันนี้</p>
        : shown.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">ไม่พบรายการที่ตรงกับคำค้น</p> : (
        <ul className="max-h-[560px] space-y-2 overflow-y-auto pr-1">
          {[...shown].reverse().map((t) => (
            <li key={t.row} className="rounded-xl border border-border bg-background/50 p-3">
              {checkToday(accounts, [t]).map((w, i) => <p key={i} className="mb-1 text-xs text-destructive">{w.text}</p>)}
              {edit === t.row ? <TxEditor tab={tab} t={t} onClose={() => setEdit(null)} onDone={onDone} /> : (<>
                <Button variant="ghost" onClick={() => setOpen(open === t.row ? null : t.row)} className="block h-auto w-full whitespace-normal p-0 text-left">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-muted-foreground">{t.time} · แถว {t.row}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs ${t.status === "สำเร็จ" ? "bg-success/15 text-success" : "bg-secondary"}`}>{t.status || "—"}</span>
                  </div>
                  <p className="mt-1 truncate text-sm"><span className="text-primary-soft">{t.fromType}</span> {t.from}{t.to && <> → {t.to}</>}</p>
                  <p className={`font-mono text-sm ${amtTone(amtOf(t.out || t.in) ?? 0)}`}>{t.out || t.in}</p>
                </Button>
                {open === t.row && (<>
                  <dl className="mt-2 grid grid-cols-2 gap-1 border-t border-border pt-2 text-xs text-muted-foreground">
                    <dt>ผู้ทำรายการ</dt><dd>{t.author}</dd>
                    <dt>เงินออก</dt><dd className={`font-mono ${amtTone(amtOf(t.out) ?? 0)}`}>{t.out || "-"}</dd>
                    <dt>เงินเข้า</dt><dd className={`font-mono ${amtTone(amtOf(t.in) ?? 0)}`}>{t.in || "-"}</dd>
                    <dt>ค่าธรรมเนียม</dt><dd className={`font-mono ${amtTone(amtOf(t.fee) ?? 0)}`}>{t.fee || "-"}</dd>
                    {t.note && <><dt>หมายเหตุ</dt><dd className="font-mono break-all">{t.note}</dd></>}
                  </dl>
                  <div className="mt-2 flex gap-2">
                    <Button variant="outline" onClick={() => setEdit(t.row)} className="flex items-center gap-1 rounded-lg border border-border px-3 py-1 text-xs hover:bg-accent"><Pencil size={12} />แก้ไข</Button>
                    <Button variant="outline" onClick={() => remove(t)} className="inline-flex items-center gap-1.5 rounded-lg border border-destructive bg-destructive-surface font-medium text-destructive-foreground shadow-sm hover:opacity-90 disabled:opacity-50 px-3 py-1 text-xs"><Trash2 size={14} />ลบ</Button>
                  </div>
                </>)}
              </>)}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

const inp = "h-9 w-full rounded-lg border border-input bg-background px-2 text-sm outline-none focus:ring-2 focus:ring-ring";
function TxEditor({ tab, t, onClose, onDone }: { tab: string; t: LedgerTx; onClose: () => void; onDone: () => void }) {
  const upd = useServerFn(updateTx);
  const [original] = useState(() => ({ row: t.row, tab, expect: transactionSnapshot(t), author: t.author || "บอท" }));
  const [kind, setKind] = useState<"transfer" | "withdraw">(t.fromType === "กดเงิน" ? "withdraw" : "transfer");
  const [from, setFrom] = useState(t.from);
  const [to, setTo] = useState(t.to);
  const [amount, setAmount] = useState(String(Math.abs(toNum(t.out))));
  const [fee, setFee] = useState(t.fee && t.fee !== "-" ? String(Math.abs(toNum(t.fee))) : "");
  const [time, setTime] = useState(t.time);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await upd({ data: { ...original, kind, from, to: kind === "transfer" ? to : undefined, amount: toNum(amount), fee: fee ? toNum(fee) : undefined, time } });
      toast.success(`แก้รายการแถว ${t.row} แล้ว`); onClose(); onDone();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 text-sm">
      <div className="flex gap-1 rounded-lg bg-secondary p-1">
        {(["transfer", "withdraw"] as const).map((k) => <Button variant="outline" key={k} onClick={() => setKind(k)} className={`flex-1 rounded-md py-1 ${kind === k ? "bg-primary text-primary-foreground" : ""}`}>{k === "transfer" ? "ย้ายเงิน" : "กดเงิน"}</Button>)}
      </div>
      <input list="acc" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="บัญชีต้นทาง" className={inp} />
      {kind === "transfer" && <input list="acc" value={to} onChange={(e) => setTo(e.target.value)} placeholder="บัญชีปลายทาง" className={inp} />}
      <div className="grid grid-cols-3 gap-2">
        <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="จำนวนเงิน" inputMode="decimal" className={`${inp} font-mono`} />
        <input value={fee} onChange={(e) => setFee(e.target.value)} placeholder="ค่าธรรมเนียม" inputMode="decimal" className={`${inp} font-mono`} />
        <input value={time} onChange={(e) => setTime(e.target.value)} placeholder="HH:MM" className={`${inp} font-mono`} />
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onClose} className="rounded-lg border border-border px-3 py-1.5 text-xs">ยกเลิก</Button>
        <Button variant="outline" onClick={save} disabled={busy || !from || toNum(amount) <= 0 || !/^\d{2}:\d{2}$/.test(time)} className="flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:bg-secondary disabled:text-muted-foreground">{busy && <Loader2 size={12} className="animate-spin" />}บันทึก</Button>
      </div>
    </div>
  );
}

function NextDayButton() {
  const run = useServerFn(addNextDay);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!confirm("สร้างแท็บรายวันถัดไปจากแท็บ ต้นฉบับ? ทำได้แม้วันนี้ยังไม่ปิดยอด ยอดยก (คอลัมน์ W) จะเว้นว่างไว้ และกดดึงยอดยกทีหลังได้")) return;
    setBusy(true);
    try {
      const r = await run();
      r.created ? toast.success(`สร้างแท็บ ${r.name} แล้ว · ยอดยกยังว่าง`) : toast.info(`มีแท็บ ${r.name} อยู่แล้ว`);
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["daySummary"] });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Button variant="outline" onClick={go} disabled={busy} className="flex h-9 items-center gap-1 rounded-lg border border-border bg-card px-3 text-sm hover:bg-accent disabled:bg-secondary disabled:text-muted-foreground">
      {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}เพิ่มวันถัดไป
    </Button>
  );
}

function ClearDepWd({ tab }: { tab: string }) {
  const run = useServerFn(clearDepWd);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const go = async (kind: "deposit" | "withdraw" | "both") => {
    if (!kind || !tab) return;
    const label = kind === "deposit" ? "ยอดฝาก" : kind === "withdraw" ? "ยอดถอน" : "ยอดฝากและถอน";
    if (!confirm(`ลบ${label}ของทุกบัญชีในแท็บ ${tab}?`)) return;
    setBusy(true);
    try { await run({ data: { kind, tab } }); alert(`ลบ${label}ของ ${tab} แล้ว`); qc.invalidateQueries({ queryKey: ["daySummary"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); }
    catch (e) { alert(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap items-center gap-1">
      {([["deposit", "ลบฝาก"], ["withdraw", "ลบถอน"]] as const).map(([k, l]) => (
        <Button variant="outline" key={k} disabled={busy} onClick={() => go(k)} className="flex h-9 items-center gap-1 rounded-lg border border-destructive/50 bg-card px-3 text-sm text-destructive hover:bg-destructive/10 disabled:bg-secondary disabled:text-muted-foreground">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}{l}
        </Button>
      ))}
    </div>
  );
}

const dailyQuery = (tab: string) => queryOptions({ queryKey: ["daySummary", tab], queryFn: () => getDaySummary({ data: { tab } }), staleTime: Infinity, retry: false });
function ExtraEdit({ tab, kind, label, total, count }: { tab: string; kind: "floating" | "creditCut"; label: string; total: number; count: number }) {
  const run = useServerFn(writeFloatingImport);
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [amt, setAmt] = useState("");
  const [n, setN] = useState("");
  const [busy, setBusy] = useState(false);
  const start = () => { setAmt(String(total)); setN(String(count)); setOpen(true); };
  const save = async (t: number, c: number) => {
    if (!Number.isFinite(t) || t < 0 || !Number.isInteger(c) || c < 0) { toast.error("ยอดหรือจำนวนไม่ถูกต้อง"); return; }
    setBusy(true);
    try { await run({ data: { tab, kind, total: Math.round(t * 100) / 100, count: c } }); toast.success(`แก้ไข${label} ${tab} แล้ว`); setOpen(false); qc.invalidateQueries({ queryKey: ["daySummary"] }); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  if (!open) return <Button variant="outline" size="sm" onClick={start} className="mt-2 h-7 gap-1 px-2 text-xs"><Pencil size={12} />แก้ไข{label}</Button>;
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
      <label className="flex items-center gap-1">{label}<input aria-label={`ยอด${label}`} inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} className="h-8 w-28 rounded-md border border-input bg-card px-2 font-mono text-sm" />฿</label>
      <label className="flex items-center gap-1">จำนวน<input aria-label={`จำนวน${label}`} inputMode="numeric" value={n} onChange={(e) => setN(e.target.value)} className="h-8 w-16 rounded-md border border-input bg-card px-2 font-mono text-sm" />รายการ</label>
      <Button size="sm" disabled={busy} onClick={() => save(toNum(amt), Number(n || 0))} className="h-8 gap-1 px-2">{busy ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />}บันทึก</Button>
      <Button size="sm" variant="outline" disabled={busy} onClick={() => setOpen(false)} className="h-8 px-2">ยกเลิก</Button>
    </div>
  );
}
function DaySummary({ tab }: { tab: string }) {
  const { data } = useSuspenseQuery(dailyQuery(tab));
  const sumColumn = (column: string) => { const idx = data.headers.findIndex((h) => h.column === column); return idx < 0 ? 0 : data.rows.reduce((n, r) => n + toNum(r.values[idx]), 0); };
  const baseDeposit = sumColumn("AD"), baseWithdraw = sumColumn("AE");
  const combined = combinedSummary(baseDeposit, baseWithdraw, data.floating.total, data.creditCut.total);
  return (
    <section className="mb-6">
      <h2 className="mb-3 font-display text-lg font-semibold">สรุปรายบัญชีรายวัน · {data.tab}</h2>
      <section aria-label="สรุปเงินฝากถอน" className="mb-4 grid gap-4 border-y border-border py-4 sm:grid-cols-2">
        <div><h3 className="text-sm text-muted-foreground">ฝากรวมฝากลอย</h3><p className={`font-mono text-xl ${amtTone(combined.deposit)}`}>+{fmtBaht(combined.deposit)} ฿</p><p className="text-xs text-muted-foreground">รายการฝาก {fmtBaht(baseDeposit)} + ฝากลอย {fmtBaht(data.floating.total)} = {fmtBaht(combined.deposit)} ฿</p><ExtraEdit tab={data.tab} kind="floating" label="ยอดลอย" total={data.floating.total} count={data.floating.count} /></div>
        <div><h3 className="text-sm text-muted-foreground">ถอนรวมตัดเครดิต</h3><p className={`font-mono text-xl ${amtTone(combined.withdraw)}`}>{fmtBaht(combined.withdraw)} ฿</p><p className="text-xs text-muted-foreground">รายการถอน {fmtBaht(Math.abs(baseWithdraw))} + ตัดเครดิต {fmtBaht(Math.abs(data.creditCut.total))} = {fmtBaht(Math.abs(combined.withdraw))} ฿</p><ExtraEdit tab={data.tab} kind="creditCut" label="ตัดเครดิต" total={Math.abs(data.creditCut.total)} count={data.creditCut.count} /></div>
        <div className="min-w-0 border-t border-border pt-5 sm:col-span-2">
          <h3 className="font-display text-2xl font-bold">ผลกำไร</h3>
          <p aria-label="ยอดผลกำไร" className={`mt-2 break-words font-mono text-4xl font-bold sm:text-5xl ${amtTone(combined.profit)}`}>{combined.profit > 0 ? "+" : ""}{fmtBaht(combined.profit)} <span className="text-xl">฿</span></p>
          <p className="mt-2 text-sm text-muted-foreground">ฝากรวม {fmtBaht(combined.deposit)} − ถอนรวม {fmtBaht(Math.abs(combined.withdraw))} = {fmtBaht(combined.profit)} ฿</p>
        </div>
        <div className="min-w-0 border-t border-border pt-5 sm:col-span-2">
          <div className="grid gap-5 sm:grid-cols-2">
            <div><h3 className="font-display text-xl font-bold">ยอดสุทธิรายวัน · บัญชีหลัก</h3><p aria-label="ยอดสุทธิรวม AF" className={`mt-2 break-words font-mono text-3xl font-bold ${amtTone(data.activeNet)}`}>{fmtBaht(data.activeNet)} <span className="text-lg">฿</span></p><p className="mt-2 text-sm text-muted-foreground">AF ของ {data.activeRows.length} บัญชี · แยกบัญชีปิดแล้ว</p></div>
            <div><h3 className="font-display text-xl font-bold">สุทธิบัญชีปิดใช้งาน</h3><p aria-label="สุทธิบัญชีปิดใช้งาน" className={`mt-2 break-words font-mono text-3xl font-bold ${amtTone(data.closedNet)}`}>{fmtBaht(data.closedNet)} <span className="text-lg">฿</span></p><p className="mt-2 text-sm text-muted-foreground">{data.closed.length} บัญชี · ใช้ยอดสุทธิเมื่อปิด</p></div>
          </div>
          <div className="mt-5 border-t border-border pt-4"><h3 className="font-display text-xl font-bold">ยอดสุทธิรวมบัญชีหลักและบัญชีปิด</h3><p aria-label="ยอดสุทธิรวมทุกบัญชี" className={`mt-2 font-mono text-3xl font-bold ${amtTone(data.totalNet)}`}>{fmtBaht(data.totalNet)} ฿</p><p className="mt-2 text-sm text-muted-foreground">{fmtBaht(data.activeNet)} + {fmtBaht(data.closedNet)} = {fmtBaht(data.totalNet)} ฿ · นับแต่ละบัญชีครั้งเดียว</p></div>
        </div>
      </section>

      <div className="max-h-[42rem] overflow-auto border border-border">
        <table className="w-full min-w-[1650px] text-sm">
          <thead className="sticky top-0 z-20 bg-card text-left">
            <tr>{data.headers.map((h, i) => <th key={h.column} className={`px-4 py-3 ${i === 0 ? "sticky left-0 z-30 min-w-[320px] bg-card" : "min-w-[120px] text-right"}`}><span className="block font-mono text-xs text-muted-foreground">{h.column}</span><span className="whitespace-nowrap">{h.label || h.column}</span></th>)}</tr>
          </thead>
          <tbody>{data.activeRows.map((r) => <tr key={r.row} className="border-t border-border">{r.values.map((v, i) => <td key={data.headers[i]?.column} className={`whitespace-nowrap px-4 py-2 ${i === 0 ? "sticky left-0 z-10 bg-card" : "text-right font-mono"} ${v.startsWith("#") ? "text-destructive" : ""} ${i >= 2 && amtOf(v) !== null ? amtTone(amtOf(v)!) : ""}`}>
            {i === 1 ? <span className={`${bankClass(v)} bank-chip rounded px-2 py-1 text-xs`}>{v}</span> : i === 0 ? <><span className={`${bankClass(r.values[1] ?? "")} bank-text font-medium`}>{v}</span><AccountTotalsEditor key={`${data.tab}:${r.row}:${v}`} tab={data.tab} row={r.row} name={v} deposit={r.values[data.headers.findIndex((h) => h.column === "AD")] ?? ""} withdraw={r.values[data.headers.findIndex((h) => h.column === "AE")] ?? ""} /></> : v}
          </td>)}</tr>)}</tbody>
        </table>
        {!data.activeRows.length && <p className="p-6 text-center text-sm text-muted-foreground">ไม่มีบัญชีในแท็บนี้</p>}
      </div>
    </section>
  );
}
function DailyExport({ tab }: { tab: string }) {
  const { data } = useSuspenseQuery(dailyQuery(tab));
  return <Button variant="outline" size="sm" onClick={() => exportDay(data)}><Download size={14} />Excel</Button>;
}
async function exportDay(d: Awaited<ReturnType<typeof getDaySummary>>) {
  const X = await import("xlsx");
  const ws = X.utils.aoa_to_sheet([d.headers.map((h) => h.column), d.headers.map((h) => h.label), ...d.activeRows.map((r) => r.values)]);
  ws["!cols"] = [{ wch: 42 }, ...d.headers.slice(1).map(() => ({ wch: 18 }))];
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, ws, "สรุปรายบัญชี");
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([["บัญชีปิดใช้งาน", "ธนาคาร", "เริ่มรวมวันที่", "เงินสุทธิ"], ...d.closed.map((a) => [a.displayName, a.bank, a.closedOn, a.net])]), "บัญชีปิดใช้งาน");
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([["ประเภท", "เงินสุทธิ"], ["บัญชีหลัก", d.activeNet], ["บัญชีปิดใช้งาน", d.closedNet], ["รวม", d.totalNet]]), "ยอดสุทธิรวม");
  X.writeFile(wb, `สรุป-${d.tab.replace(/\//g, "-")}.xlsx`);
}
// Slip Log review loads only when the user asks for it, to save Sheets read quota.
function SlipFailures({ tab }: { tab: string }) {
  const [show, setShow] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const q = useQuery({ queryKey: ["slipReview", tab], queryFn: () => getSlipReview({ data: { tab } }), enabled: show, staleTime: Infinity, retry: false });
  const entries = (q.data?.missing ?? []) as (SlipHistory & { reason: string })[];
  const runRetry = async () => {
    setRetrying(true);
    try {
      const r = await retryUnreadSlips();
      if (r.saved > 0) toast.success(`อ่านย้อนหลังสำเร็จ: บันทึกแล้ว ${r.saved} รายการ`);
      else if (r.stopped === "กำลังอ่านย้อนหลังอยู่แล้ว") toast.info("กำลังอ่านย้อนหลังอยู่แล้ว กรุณารอสักครู่");
      else if (r.stopped) toast.error(`หยุดอ่านย้อนหลัง: ${r.stopped}`);
      else toast.info(`ลองอ่าน ${r.tried} รายการ — ไม่มีรายการที่บันทึกได้ (ดูเหตุผลในตาราง)`);
      setShow(true);
      await q.refetch();
    } catch (e) { toast.error((e as Error).message); } finally { setRetrying(false); }
  };
  return (
    <section className="mt-6">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-display text-lg font-semibold">รายการสลิปที่ยังไม่ลงชีต</h2>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={runRetry} disabled={retrying} className="flex h-9 items-center gap-1 rounded-lg border border-border bg-card px-3 text-sm hover:bg-accent disabled:opacity-50">
            {retrying ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}อ่านรอตรวจย้อนหลัง
          </Button>
          <Button variant="outline" onClick={() => (show ? q.refetch() : setShow(true))} disabled={q.isFetching} className="flex h-9 items-center gap-1 rounded-lg border border-border bg-card px-3 text-sm hover:bg-accent disabled:opacity-50">
            {q.isFetching ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}{show ? "โหลดใหม่" : "โหลดรายการสลิป"}
          </Button>
        </div>
      </div>
      {!show ? <p className="text-sm text-muted-foreground">กด "โหลดรายการสลิป" เพื่อดึงข้อมูลจาก Slip Log (ประหยัดโควต้าชีต)</p>
        : q.isError ? <p className="text-sm text-destructive">{(q.error as Error).message}</p>
        : q.isFetching ? <p className="text-sm text-muted-foreground">กำลังโหลด…</p>
        : entries.length === 0 ? <p className="flex items-center gap-2 rounded-2xl border border-success/40 bg-success/10 p-3 text-sm text-success"><Check size={16} />ไม่มีสลิปค้างลงชีต</p>
        : <div className="overflow-auto border border-border"><table className="w-full min-w-[650px] text-sm"><thead className="bg-card text-left text-muted-foreground"><tr><th className="p-3">เวลารับ</th><th>ยอด</th><th>เลขอ้างอิง</th><th>สถานะ / เหตุผล</th></tr></thead><tbody>{entries.map((e) => <tr key={`${e.chatId}|${e.msgId}`} className="border-t border-border"><td className="p-3 font-mono">{e.time}</td><td className={amtTone(amtOf(e.amount ?? "") ?? 0)}>{e.amount || "—"}</td><td>{e.ref || "—"}</td><td className="py-3"><span className="text-destructive">{e.reason}</span><p className="break-words text-xs text-muted-foreground">{e.note}</p></td></tr>)}</tbody></table></div>}
    </section>
  );
}

