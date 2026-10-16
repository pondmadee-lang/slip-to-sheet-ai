import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Suspense, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, ChevronLeft, ChevronRight, Loader2, Pencil, RefreshCw, Terminal, Trash2, AlertTriangle, Download } from "lucide-react";
import { addNextDay, clearCarry, clearDepWd, findMissingSlips, repostSlip, getDaySummary, carryForward, deleteTx, updateTx } from "@/lib/admin.functions";
import { checkToday } from "@/lib/checks";
import { Nav } from "@/components/Nav";
import { bankClass } from "@/lib/bankStyle";
import { getDashboard, runCommand } from "@/lib/slip.functions";
import { fmtBaht, toNum, type LedgerTx, type MasterAccount } from "@/lib/ledger";

const dashQuery = (tab = "") => queryOptions({ queryKey: ["dashboard", tab], queryFn: () => getDashboard({ data: { tab } }), staleTime: 60_000, retry: false });

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "ตารางเทพ — ภาพรวมบัญชีวันนี้" },
      { name: "description", content: "ภาพรวมยอดบัญชี รายการวันนี้ และคำสั่งด่วนของตารางเทพ" },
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

  const totals = useMemo(() => {
    const t = { net: 0, in: 0, out: 0 };
    for (const a of data.accounts) { t.net += a.net; t.in += a.received + a.cashIn; t.out += a.moved + a.withdrawn; }
    return t;
  }, [data.accounts]);

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
      <Nav />
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.3em] text-primary">Slip Ledger</p>
          <h1 className="font-display text-3xl font-bold sm:text-4xl">ตารางเทพ</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            <span className="inline-flex items-center gap-1 align-middle">
              <button aria-label="วันก่อนหน้า" disabled={data.tabs.indexOf(data.today) <= 0} onClick={() => setView(data.tabs[data.tabs.indexOf(data.today) - 1] ?? "")} className="grid h-7 w-7 place-items-center rounded-md border border-border bg-card hover:bg-accent disabled:opacity-40"><ChevronLeft size={14} /></button>
              <select value={data.today} onChange={(e) => setView(e.target.value)} className="h-7 rounded-md border border-input bg-card px-2 font-mono text-sm text-foreground">
                {data.tabs.includes(data.today) ? null : <option value={data.today}>{data.today}</option>}
                {data.tabs.map((t) => <option key={t} value={t}>{t}</option>)}
              </select>
              <button aria-label="วันถัดไป" disabled={data.tabs.indexOf(data.today) < 0 || data.tabs.indexOf(data.today) >= data.tabs.length - 1} onClick={() => setView(data.tabs[data.tabs.indexOf(data.today) + 1] ?? "")} className="grid h-7 w-7 place-items-center rounded-md border border-border bg-card hover:bg-accent disabled:opacity-40"><ChevronRight size={14} /></button>
              {data.today !== data.realToday && <button onClick={() => setView("")} className="ml-1 rounded-full bg-primary/15 px-2 py-0.5 text-xs text-primary">กลับวันนี้</button>}
            </span>
            {!data.hasToday && <span className="ml-2 rounded-full bg-secondary px-2 py-0.5 text-xs">ยังไม่มี — จะสร้างจาก ต้นฉบับ เมื่อบันทึกครั้งแรก</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted-foreground">ผู้ทำรายการ</label>
          <input value={operator} onChange={(e) => setOperator(e.target.value)} className="h-9 w-28 rounded-lg border border-input bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-ring" />
          <CarryButton tab={data.today} onDone={refresh} />
          <MissingSlipsButton tab={data.today} names={data.accounts.map((a) => a.name)} onDone={refresh} />
          <NextDayButton />
          <button onClick={refresh} className="grid h-9 w-9 place-items-center rounded-lg border border-border bg-card hover:bg-accent" aria-label="รีเฟรช"><RefreshCw size={16} /></button>
        </div>
      </header>

      <Suspense fallback={null}><DaySummary tab={data.today} setTab={setView} /></Suspense>

      <section className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="ยอดสุทธิรวม" value={totals.net} highlight />
        <Stat label="รับเข้าวันนี้" value={totals.in} />
        <Stat label="ออกวันนี้" value={totals.out} />
      </section>

      <Checks accounts={data.accounts} items={data.transactions} />

      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <div className="space-y-6">
          <CommandBar operator={operator} onDone={refresh} />
          <p className="rounded-2xl border border-dashed border-border p-4 text-sm text-muted-foreground">สแกนสลิปได้ทางบอต Telegram @SlipOcrwingclubBot — ส่งรูปสลิปเข้าแชต ระบบจะอ่านและบันทึกลงแท็บวันนี้ให้</p>
        </div>
        <Transactions tab={data.today} items={data.transactions} accounts={data.accounts} onDone={refresh} />
      </div>

      <Accounts accounts={data.accounts} />
    </div>
  );
}

function Stat({ label, value, highlight }: { label: string; value: number; highlight?: boolean }) {
  return (
    <div className={`rounded-2xl border border-border p-4 ${highlight ? "bg-[image:var(--gradient-gold)] text-primary-foreground shadow-[var(--glow)]" : "bg-card"}`}>
      <p className={`text-xs ${highlight ? "opacity-80" : "text-muted-foreground"}`}>{label}</p>
      <p className="mt-1 font-mono text-2xl">{fmtBaht(value)} <span className="text-sm">฿</span></p>
    </div>
  );
}

function Panel({ title, icon, children, right }: { title: string; icon: React.ReactNode; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-border bg-card p-4 sm:p-5">
      <div className="mb-4 flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><span className="text-primary">{icon}</span>{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

function CommandBar({ operator, onDone }: { operator: string; onDone: () => void }) {
  const run = useServerFn(runCommand);
  const [cmd, setCmd] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cmd.trim()) return;
    setBusy(true);
    try {
      const r = await run({ data: { command: cmd, author: operator || "บอท" } });
      toast.success(r.summary, { description: `บันทึกที่แท็บ ${r.tab} แถว ${r.row}` });
      setCmd("");
      onDone();
    } catch (err: any) {
      toast.error(err.message);
    } finally { setBusy(false); }
  };
  return (
    <Panel title="คำสั่งด่วน" icon={<Terminal size={18} />}>
      <form onSubmit={submit} className="flex gap-2">
        <input value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="U34 02.54 1000  หรือ  3955 10000 0992" className="h-11 flex-1 rounded-xl border border-input bg-background px-4 font-mono text-sm outline-none focus:ring-2 focus:ring-ring" />
        <button disabled={busy} className="h-11 rounded-xl bg-primary px-5 font-medium text-primary-foreground disabled:opacity-60">{busy ? <Loader2 className="animate-spin" size={18} /> : "บันทึก"}</button>
      </form>
      <p className="mt-2 text-xs text-muted-foreground">U34 02.54 1000 [20] = กดเงินจากบัญชีแถว U34 (เลขท้าย = ค่าธรรมเนียม) · 3955 10000 0992 [hh.mm] = ย้ายเงินด้วยรหัส 4 ตัว</p>
    </Panel>
  );
}

function Checks({ accounts, items }: { accounts: MasterAccount[]; items: LedgerTx[] }) {
  const w = useMemo(() => checkToday(accounts, items), [accounts, items]);
  if (!w.length) return <p className="mb-6 flex items-center gap-2 rounded-2xl border border-success/40 bg-success/10 p-3 text-sm text-success"><Check size={16} />ตรวจแล้ว ไม่พบยอดผิดปกติในวันนี้</p>;
  return (
    <section className="mb-6 rounded-2xl border border-destructive/40 bg-destructive/10 p-4">
      <h2 className="mb-2 flex items-center gap-2 font-display font-semibold text-destructive"><AlertTriangle size={16} />พบ {w.length} จุดที่ควรตรวจ</h2>
      <ul className="max-h-48 space-y-1 overflow-y-auto text-sm">{w.map((x, i) => <li key={i} className={x.level === "error" ? "text-destructive" : "text-foreground/80"}>• {x.text}</li>)}</ul>
    </section>
  );
}

function Transactions({ tab, items, accounts, onDone }: { tab: string; items: LedgerTx[]; accounts: MasterAccount[]; onDone: () => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const [edit, setEdit] = useState<number | null>(null);
  const del = useServerFn(deleteTx);
  const remove = async (t: LedgerTx) => {
    if (!window.confirm(`ลบรายการแถว ${t.row} (${t.time} ${t.from}${t.to ? " → " + t.to : ""} ${t.out})?`)) return;
    try { await del({ data: { row: t.row, tab } }); toast.success(`ลบรายการแถว ${t.row} แล้ว`); onDone(); } catch (e: any) { toast.error(e.message); }
  };
  return (
    <Panel title={`รายการ ${tab}`} icon={<Check size={18} />} right={<span className="text-xs text-muted-foreground">{items.length} รายการ</span>}>
      <datalist id="acc">{accounts.map((a) => <option key={a.row} value={a.name} />)}</datalist>
      {items.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">ยังไม่มีรายการวันนี้</p> : (
        <ul className="max-h-[560px] space-y-2 overflow-y-auto pr-1">
          {[...items].reverse().map((t) => (
            <li key={t.row} className="rounded-xl border border-border bg-background/50 p-3">
              {edit === t.row ? <TxEditor tab={tab} t={t} onClose={() => setEdit(null)} onDone={onDone} /> : (<>
                <button onClick={() => setOpen(open === t.row ? null : t.row)} className="w-full text-left">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-muted-foreground">{t.time} · แถว {t.row}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs ${t.status === "สำเร็จ" ? "bg-success/15 text-success" : "bg-secondary"}`}>{t.status || "—"}</span>
                  </div>
                  <p className="mt-1 truncate text-sm"><span className="text-primary">{t.fromType}</span> {t.from}{t.to && <> → {t.to}</>}</p>
                  <p className="font-mono text-sm">{t.out || t.in}</p>
                </button>
                {open === t.row && (<>
                  <dl className="mt-2 grid grid-cols-2 gap-1 border-t border-border pt-2 text-xs text-muted-foreground">
                    <dt>ผู้ทำรายการ</dt><dd>{t.author}</dd>
                    <dt>เงินออก</dt><dd className="font-mono">{t.out || "-"}</dd>
                    <dt>เงินเข้า</dt><dd className="font-mono">{t.in || "-"}</dd>
                    <dt>ค่าธรรมเนียม</dt><dd className="font-mono">{t.fee || "-"}</dd>
                    {t.note && <><dt>หมายเหตุ</dt><dd className="font-mono break-all">{t.note}</dd></>}
                  </dl>
                  <div className="mt-2 flex gap-2">
                    <button onClick={() => setEdit(t.row)} className="flex items-center gap-1 rounded-lg border border-border px-3 py-1 text-xs hover:bg-accent"><Pencil size={12} />แก้ไข</button>
                    <button onClick={() => remove(t)} className="flex items-center gap-1 rounded-lg border border-destructive/40 px-3 py-1 text-xs text-destructive hover:bg-destructive/15"><Trash2 size={12} />ลบ</button>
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
      await upd({ data: { row: t.row, tab, kind, from, to: kind === "transfer" ? to : undefined, amount: toNum(amount), fee: fee ? toNum(fee) : undefined, time, author: t.author || "บอท" } });
      toast.success(`แก้รายการแถว ${t.row} แล้ว`); onClose(); onDone();
    } catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-2 text-sm">
      <div className="flex gap-1 rounded-lg bg-secondary p-1">
        {(["transfer", "withdraw"] as const).map((k) => <button key={k} onClick={() => setKind(k)} className={`flex-1 rounded-md py-1 ${kind === k ? "bg-primary text-primary-foreground" : ""}`}>{k === "transfer" ? "ย้ายเงิน" : "กดเงิน"}</button>)}
      </div>
      <input list="acc" value={from} onChange={(e) => setFrom(e.target.value)} placeholder="บัญชีต้นทาง" className={inp} />
      {kind === "transfer" && <input list="acc" value={to} onChange={(e) => setTo(e.target.value)} placeholder="บัญชีปลายทาง" className={inp} />}
      <div className="grid grid-cols-3 gap-2">
        <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="จำนวนเงิน" inputMode="decimal" className={`${inp} font-mono`} />
        <input value={fee} onChange={(e) => setFee(e.target.value)} placeholder="ค่าธรรมเนียม" inputMode="decimal" className={`${inp} font-mono`} />
        <input value={time} onChange={(e) => setTime(e.target.value)} placeholder="HH:MM" className={`${inp} font-mono`} />
      </div>
      <div className="flex justify-end gap-2">
        <button onClick={onClose} className="rounded-lg border border-border px-3 py-1.5 text-xs">ยกเลิก</button>
        <button onClick={save} disabled={busy || !from || toNum(amount) <= 0 || !/^\d{2}:\d{2}$/.test(time)} className="flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50">{busy && <Loader2 size={12} className="animate-spin" />}บันทึก</button>
      </div>
    </div>
  );
}

function Accounts({ accounts }: { accounts: MasterAccount[] }) {
  const banks = useMemo(() => [...new Set(accounts.map((a) => a.bank))], [accounts]);
  const [bank, setBank] = useState("ทั้งหมด");
  const [active, setActive] = useState(false);
  const list = accounts.filter((a) => (bank === "ทั้งหมด" || a.bank === bank) && (!active || a.net || a.received || a.moved || a.withdrawn));
  return (
    <section className="mt-6">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-2 font-display text-lg font-semibold">บัญชี Master</h2>
        {["ทั้งหมด", ...banks].map((b) => (
          <button key={b} onClick={() => setBank(b)} className={`rounded-full border px-3 py-1 text-xs font-medium transition ${b === "ทั้งหมด" ? (bank === b ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card") : `${bankClass(b)} ${bank === b ? "bank-chip-on" : "bank-chip"}`}`}>{b}</button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />เฉพาะที่มีความเคลื่อนไหว</label>
      </div>
      <Suspense>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {list.map((a) => (
            <div key={a.row} className={`bank-card ${bankClass(a.bank)} rounded-xl border border-border bg-card p-3 shadow-sm transition hover:-translate-y-0.5`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{a.name.replace(/\s\S+\s\d+$/, "")}</p>
                  <p className="mt-0.5 flex items-center gap-1.5 font-mono text-xs text-muted-foreground"><span className={`${bankClass(a.bank)} bank-chip rounded px-1.5 py-px font-sans text-[10px] font-semibold`}>{a.bank}</span>{a.number}</p>
                </div>
                <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 font-mono text-[10px]">U{a.row}{a.code ? ` · ${a.code}` : ""}</span>
              </div>
              <p className={`mt-2 font-mono text-lg ${a.net < 0 ? "text-destructive" : ""}`}>{fmtBaht(a.net)}</p>
              <div className="mt-1 flex gap-3 text-[11px] text-muted-foreground">
                <span>รับ {fmtBaht(a.received)}</span><span>ย้าย {fmtBaht(a.moved)}</span><span>กด {fmtBaht(a.withdrawn)}</span>
              </div>
              {a.status && <p className="mt-1 truncate text-[11px] text-primary">{a.status}</p>}
            </div>
          ))}
        </div>
      </Suspense>
    </section>
  );
}

function CarryButton({ tab, onDone }: { tab: string; onDone: () => void }) {
  const run = useServerFn(carryForward);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!confirm(`ดึงยอดสุทธิของวันก่อนหน้ามาใส่ยอดยก (คอลัมน์ W) ของแท็บ ${tab}? ค่าเดิมในยอดยกจะถูกแทนที่`)) return;
    setBusy(true);
    try {
      const r = await run({ data: { tab } });
      toast.success(`ดึงยอดจาก ${r.from} → ${r.to} สำเร็จ ${r.matched} บัญชี${r.missing.length ? ` · ไม่พบยอด ${r.missing.length} บัญชี` : ""}`);
      onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const clear = useServerFn(clearCarry);
  const wipe = async () => {
    if (!confirm(`ลบยอดยก (คอลัมน์ W) ทั้งหมดของแท็บ ${tab}?`)) return;
    setBusy(true);
    try { await clear({ data: { tab } }); toast.success(`ลบยอดยกของ ${tab} แล้ว`); onDone(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <>
      <button onClick={go} disabled={busy} className="flex h-9 items-center gap-1 rounded-lg border border-border bg-card px-3 text-sm hover:bg-accent disabled:opacity-50">
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}ดึงยอดยก
      </button>
      <button onClick={wipe} disabled={busy} className="h-9 rounded-lg bg-destructive px-3 text-sm text-destructive-foreground hover:opacity-90 disabled:opacity-50">ลบยอดยก</button>
    </>
  );
}

function NextDayButton() {
  const run = useServerFn(addNextDay);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!confirm("สร้างแท็บรายวันถัดไปจากแท็บ ต้นฉบับ?")) return;
    setBusy(true);
    try {
      const r = await run();
      r.created ? toast.success(`สร้างแท็บ ${r.name} แล้ว`) : toast.info(`มีแท็บ ${r.name} อยู่แล้ว`);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <button onClick={go} disabled={busy} className="flex h-9 items-center gap-1 rounded-lg border border-border bg-card px-3 text-sm hover:bg-accent disabled:opacity-50">
      {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}เพิ่มวันถัดไป
    </button>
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
      {([["deposit", "ลบฝาก"], ["withdraw", "ลบถอน"], ["both", "ลบทั้งคู่"]] as const).map(([k, l]) => (
        <button key={k} disabled={busy} onClick={() => go(k)} className="flex h-9 items-center gap-1 rounded-lg border border-destructive/50 bg-background px-3 text-sm text-destructive hover:bg-destructive/10 disabled:opacity-50">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}{l}
        </button>
      ))}
    </div>
  );
}

function DaySummary({ tab, setTab }: { tab: string; setTab: (t: string) => void }) {
  const { data } = useSuspenseQuery(queryOptions({ queryKey: ["daySummary", tab], queryFn: () => getDaySummary({ data: { tab } }), staleTime: 60_000, retry: false }));
  const cols = DAY_COLS;
  const tot = cols.map((c) => data.accounts.reduce((t, a) => t + Number(a[c.k] ?? 0), 0));
  const stick = "sticky left-0 z-10 bg-card";
  return (
    <section className="mb-6 rounded-xl border border-border bg-card p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-lg font-semibold">สรุปรายบัญชีของแท็บ <span className="text-xs font-normal text-muted-foreground">เลื่อนซ้าย-ขวาเพื่อดูทุกคอลัมน์</span></h2>
        <div className="flex flex-wrap items-center gap-2">
        <ClearDepWd tab={data.tab} />
        <button onClick={() => exportDay(data)} className="flex h-9 items-center gap-1 rounded-lg border border-border bg-background px-3 text-sm hover:bg-accent"><Download size={14} />Excel</button>
        <select value={data.tab} onChange={(e) => setTab(e.target.value)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
          {data.tabs.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        </div>
      </div>
      <div className="max-h-[32rem] overflow-auto rounded-lg border border-border">
        <table className="w-full min-w-[1100px] text-sm">
          <thead className="sticky top-0 z-20 bg-card text-left text-xs text-muted-foreground">
            <tr><th className={`${stick} z-30 min-w-[260px] px-3 py-2`}>บัญชี</th>{cols.map((c) => <th key={c.k} className="whitespace-nowrap px-3 text-right">{c.l}</th>)}</tr>
          </thead>
          <tbody>
            {data.accounts.map((a) => (
              <tr key={a.name} className="border-t border-border">
                <td className={`${stick} whitespace-nowrap px-3 py-2`}><span className={`${bankClass(a.name.split(" ")[1] ?? "")} bank-chip mr-2 inline-block w-14 rounded px-1.5 py-px text-center text-[10px] font-semibold`}>{a.name.split(" ")[1] ?? "-"}</span>{a.name}</td>
                {cols.map((c) => { const v = Number(a[c.k] ?? 0); return <td key={c.k} className={`whitespace-nowrap px-3 text-right font-mono ${c.k === "balance" ? (v < 0 ? "font-semibold text-destructive" : "font-semibold") : c.k === "fee" ? "text-destructive" : ""}`}>{fmtBaht(v)}</td>; })}
              </tr>
            ))}
            <tr className="border-t-2 border-border font-semibold">
              <td className={`${stick} px-3 py-2`}>รวม</td>
              {tot.map((v, i) => <td key={i} className="whitespace-nowrap px-3 text-right font-mono">{fmtBaht(v)}</td>)}
            </tr>
          </tbody>
        </table>
        {!data.accounts.length && <p className="py-4 text-center text-sm text-muted-foreground">ไม่มีรายการ</p>}
      </div>
    </section>
  );
}

const DAY_COLS = [
  { k: "carry", l: "ยอดยก" }, { k: "received", l: "เงินเข้า" }, { k: "moved", l: "ย้ายออก" }, { k: "withdrawn", l: "กดเงิน" },
  { k: "fee", l: "ค่าธรรมเนียม" }, { k: "deposit", l: "ฝาก" }, { k: "withdraw", l: "ถอน" }, { k: "balance", l: "ยอดสุทธิ" },
] as const;

async function exportDay(d: Awaited<ReturnType<typeof getDaySummary>>) {
  const X = await import("xlsx");
  const head = ["บัญชี", ...DAY_COLS.map((c) => c.l)];
  const rows = d.accounts.map((a) => [a.name, ...DAY_COLS.map((c) => Number(a[c.k] ?? 0))]);
  const sum = (i: number) => rows.reduce((t, r) => t + Number(r[i]), 0);
  const ws = X.utils.aoa_to_sheet([head, ...rows, ["รวม", ...DAY_COLS.map((_, i) => sum(i + 1))]]);
  ws["!cols"] = [{ wch: 36 }, ...Array(DAY_COLS.length).fill({ wch: 14 })];
  const wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, ws, "สรุปรายบัญชี");
  X.writeFile(wb, `สรุป-${d.tab.replace(/\//g, "-")}.xlsx`);
}

function MissingSlipsButton({ tab, names, onDone }: { tab: string; names: string[]; onDone: () => void }) {
  const run = useServerFn(findMissingSlips);
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<Awaited<ReturnType<typeof run>> | null>(null);
  const go = async () => {
    setBusy(true);
    try { setRes(await run({ data: { tab } })); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <>
      <button onClick={go} disabled={busy} className="flex h-9 items-center gap-1 rounded-lg border border-border bg-card px-3 text-sm hover:bg-accent disabled:opacity-50">
        {busy ? <Loader2 size={14} className="animate-spin" /> : <AlertTriangle size={14} />}ตรวจสลิปตกหล่น
      </button>
      {res && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-background/80 p-4" onClick={() => setRes(null)}>
          <div className="max-h-[80vh] w-full max-w-2xl overflow-auto rounded-2xl border border-border bg-card p-5" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-lg font-semibold">สลิปตกหล่น — แท็บ {res.tab}</h3>
            <p className="mt-1 text-sm text-muted-foreground">บอทได้รับ {res.received} รูป · ลงชีตครบ {res.ok} · ตกหล่น {res.missing.length}</p>
            {res.missing.length === 0 ? (
              <p className="mt-4 rounded-lg bg-primary/15 px-3 py-2 text-sm text-primary">✓ ไม่มีสลิปตกหล่น</p>
            ) : (
              <table className="mt-4 w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">เวลารับ</th><th>ยอด</th><th>เลขอ้างอิง</th><th>สาเหตุ</th><th></th></tr></thead>
                <tbody>
                  {res.missing.map((m, i) => (
                    <tr key={i} className="border-t border-border align-top">
                      <td className="py-2 font-mono">{m.time}</td>
                      <td className="font-mono">{m.amount ? fmtBaht(toNum(m.amount)) : "—"}</td>
                      <td className="font-mono text-xs">{m.ref || "—"}</td>
                      <td><span className="text-destructive">{m.reason}</span>{m.note && <div className="text-xs text-muted-foreground">{m.note}</div>}</td>
                      <td className="py-2 pl-2"><Repost tab={res.tab} msgId={m.msgId} names={names} needPick={m.reason === "จับคู่ไม่ได้"} onDone={() => { setRes({ ...res, ok: res.ok + 1, missing: res.missing.filter((x) => x !== m) }); onDone(); }} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <button onClick={() => setRes(null)} className="mt-4 h-9 rounded-lg border border-border px-4 text-sm hover:bg-accent">ปิด</button>
          </div>
        </div>
      )}
    </>
  );
}

function Repost({ tab, msgId, names, needPick, onDone }: { tab: string; msgId: string; names: string[]; needPick: boolean; onDone: () => void }) {
  const run = useServerFn(repostSlip);
  const [busy, setBusy] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const go = async () => {
    setBusy(true);
    try {
      const r = await run({ data: { tab, msgId, from: from || undefined, to: to || undefined } });
      toast.success(`ลงรายการแล้ว แถว ${r.row}${r.status === "รอตรวจ" ? " (รอตรวจ)" : ""}`);
      onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="flex min-w-36 flex-col gap-1">
      {needPick && (
        <>
          <select value={from} onChange={(e) => setFrom(e.target.value)} className="h-8 rounded border border-border bg-background px-1 text-xs">
            <option value="">ต้นทาง…</option>{names.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <select value={to} onChange={(e) => setTo(e.target.value)} className="h-8 rounded border border-border bg-background px-1 text-xs">
            <option value="">ปลายทาง (อัตโนมัติ)</option>{names.map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </>
      )}
      <button onClick={go} disabled={busy} className="h-8 rounded-lg bg-primary px-2 text-xs text-primary-foreground hover:opacity-90 disabled:opacity-50">
        {busy ? "กำลังลง…" : "ลงรายการย้อนหลัง"}
      </button>
    </div>
  );
}
