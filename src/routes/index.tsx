import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Suspense, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, Loader2, RefreshCw, Terminal, AlertTriangle } from "lucide-react";
import { Nav } from "@/components/Nav";
import { getDashboard, runCommand } from "@/lib/slip.functions";
import { fmtBaht, type MasterAccount } from "@/lib/ledger";

const dashQuery = queryOptions({ queryKey: ["dashboard"], queryFn: () => getDashboard(), staleTime: 60_000, retry: false });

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
  loader: ({ context }) => context.queryClient.ensureQueryData(dashQuery),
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
  const { data } = useSuspenseQuery(dashQuery);
  const qc = useQueryClient();
  const [operator, setOperator] = useOperator();
  const refresh = () => qc.invalidateQueries({ queryKey: ["dashboard"] });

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
            แท็บวันนี้ <span className="font-mono text-foreground">{data.today}</span>
            {!data.hasToday && <span className="ml-2 rounded-full bg-secondary px-2 py-0.5 text-xs">ยังไม่มี — จะสร้างจาก ต้นฉบับ เมื่อบันทึกครั้งแรก</span>}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label className="text-xs text-muted-foreground">ผู้ทำรายการ</label>
          <input value={operator} onChange={(e) => setOperator(e.target.value)} className="h-9 w-28 rounded-lg border border-input bg-card px-3 text-sm outline-none focus:ring-2 focus:ring-ring" />
          <button onClick={refresh} className="grid h-9 w-9 place-items-center rounded-lg border border-border bg-card hover:bg-accent" aria-label="รีเฟรช"><RefreshCw size={16} /></button>
        </div>
      </header>

      <section className="mb-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat label="ยอดสุทธิรวม" value={totals.net} highlight />
        <Stat label="รับเข้าวันนี้" value={totals.in} />
        <Stat label="ออกวันนี้" value={totals.out} />
      </section>

      <div className="grid gap-6 lg:grid-cols-[1.1fr_1fr]">
        <div className="space-y-6">
          <CommandBar operator={operator} onDone={refresh} />
          <p className="rounded-2xl border border-dashed border-border p-4 text-sm text-muted-foreground">สแกนสลิปได้ทางบอต Telegram @SlipOcrwingclubBot — ส่งรูปสลิปเข้าแชต ระบบจะอ่านและบันทึกลงแท็บวันนี้ให้</p>
        </div>
        <Transactions items={data.transactions} />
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
      <p className="mt-2 text-xs text-muted-foreground">U34 02.54 1000 = กดเงินจากบัญชีแถว U34 · 3955 10000 0992 [hh.mm] = ย้ายเงินด้วยรหัส 4 ตัว</p>
    </Panel>
  );
}

function Transactions({ items }: { items: Awaited<ReturnType<typeof getDashboard>>["transactions"] }) {
  const [open, setOpen] = useState<number | null>(null);
  return (
    <Panel title="รายการวันนี้" icon={<Check size={18} />} right={<span className="text-xs text-muted-foreground">{items.length} รายการ</span>}>
      {items.length === 0 ? <p className="py-10 text-center text-sm text-muted-foreground">ยังไม่มีรายการวันนี้</p> : (
        <ul className="max-h-[560px] space-y-2 overflow-y-auto pr-1">
          {[...items].reverse().map((t) => (
            <li key={t.row}>
              <button onClick={() => setOpen(open === t.row ? null : t.row)} className="w-full rounded-xl border border-border bg-background/50 p-3 text-left hover:bg-accent">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-muted-foreground">{t.time} · แถว {t.row}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs ${t.status === "สำเร็จ" ? "bg-success/15 text-success" : "bg-secondary"}`}>{t.status || "—"}</span>
                </div>
                <p className="mt-1 truncate text-sm"><span className="text-primary">{t.fromType}</span> {t.from}{t.to && <> → {t.to}</>}</p>
                <p className="font-mono text-sm">{t.out || t.in}</p>
                {open === t.row && (
                  <dl className="mt-2 grid grid-cols-2 gap-1 border-t border-border pt-2 text-xs text-muted-foreground">
                    <dt>ผู้ทำรายการ</dt><dd>{t.author}</dd>
                    <dt>เงินออก</dt><dd className="font-mono">{t.out || "-"}</dd>
                    <dt>เงินเข้า</dt><dd className="font-mono">{t.in || "-"}</dd>
                    <dt>ค่าธรรมเนียม</dt><dd className="font-mono">{t.fee || "-"}</dd>
                    {t.note && <><dt>หมายเหตุ</dt><dd className="font-mono break-all">{t.note}</dd></>}
                  </dl>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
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
          <button key={b} onClick={() => setBank(b)} className={`rounded-full border px-3 py-1 text-xs ${bank === b ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card"}`}>{b}</button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />เฉพาะที่มีความเคลื่อนไหว</label>
      </div>
      <Suspense>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {list.map((a) => (
            <div key={a.row} className="rounded-xl border border-border bg-card p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{a.name.replace(/\s\S+\s\d+$/, "")}</p>
                  <p className="font-mono text-xs text-muted-foreground">{a.bank} {a.number}</p>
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
