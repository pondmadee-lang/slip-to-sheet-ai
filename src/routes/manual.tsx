import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowRightLeft, Banknote, ClipboardList, Loader2 } from "lucide-react";
import { addPending, getDashboard, getPending, saveManual } from "@/lib/slip.functions";
import type { MasterAccount } from "@/lib/ledger";
import { Nav } from "@/components/Nav";

const dashQuery = queryOptions({ queryKey: ["dashboard"], queryFn: () => getDashboard(), staleTime: 60_000, retry: false });
const pendingQuery = queryOptions({ queryKey: ["pending"], queryFn: () => getPending(), staleTime: 30_000, retry: false });

export const Route = createFileRoute("/manual")({
  head: () => ({
    meta: [
      { title: "บันทึกด้วยมือ — ตารางเทพ" },
      { name: "description", content: "ลงค่าคงค้าง กดเงิน และย้ายเงินแบบไม่มีสลิปลงตารางเทพจากหน้าเว็บ" },
      { property: "og:title", content: "บันทึกด้วยมือ — ตารางเทพ" },
      { property: "og:description", content: "ฟอร์มลงค่าคงค้าง กดเงิน และย้ายเงินแบบง่าย" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(dashQuery), context.queryClient.ensureQueryData(pendingQuery)]),
  component: ManualPage,
});

const inp = "h-11 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring";
const nowHM = () => new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" });
const TABS = [
  { k: "pending", label: "ค่าคงค้าง", sub: "ช่อง N–S", icon: ClipboardList },
  { k: "withdraw", label: "กดเงิน", sub: "ช่อง A–L", icon: Banknote },
  { k: "transfer", label: "ย้ายเงิน", sub: "ไม่มีสลิป", icon: ArrowRightLeft },
] as const;

function Field({ label, col, children }: { label: string; col?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">{col && <span className="rounded bg-secondary px-1.5 font-mono text-[10px] text-foreground">{col}</span>}{label}</span>
      {children}
    </label>
  );
}

function AccountSelect({ accounts, value, onChange }: { accounts: MasterAccount[]; value: string; onChange: (v: string) => void }) {
  return (
    <>
      <input list="acc-list" value={value} onChange={(e) => onChange(e.target.value)} placeholder="พิมพ์ชื่อหรือเลขบัญชี" className={inp} required />
      <datalist id="acc-list">{accounts.map((a) => <option key={a.row} value={a.name} />)}</datalist>
    </>
  );
}

function ManualPage() {
  const { data } = useSuspenseQuery(dashQuery);
  const [tab, setTab] = useState<(typeof TABS)[number]["k"]>("pending");
  return (
    <div className="mx-auto max-w-4xl px-4 pb-16 pt-6 sm:px-6">
      <Nav />
      <h1 className="font-display text-3xl font-bold">บันทึกด้วยมือ</h1>
      <p className="mt-1 text-sm text-muted-foreground">ลงในแท็บ {data.realToday}</p>
      <div className="mt-4 grid grid-cols-3 gap-2">
        {TABS.map(({ k, label, sub, icon: I }) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-2xl border p-3 text-left transition ${tab === k ? "border-primary bg-primary text-primary-foreground shadow-md" : "border-border bg-card hover:border-primary/50"}`}>
            <I size={18} />
            <p className="mt-2 text-sm font-semibold">{label}</p>
            <p className={`text-[11px] ${tab === k ? "opacity-80" : "text-muted-foreground"}`}>{sub}</p>
          </button>
        ))}
      </div>
      <div className="mt-4">
        {tab === "pending" ? <PendingForm accounts={data.accounts} /> : <MoveForm key={tab} kind={tab} accounts={data.accounts} />}
      </div>
    </div>
  );
}

function useAuthor() {
  const [author, set] = useState("");
  useEffect(() => { set(localStorage.getItem("manual-author") ?? ""); }, []);
  return [author, (v: string) => { set(v); localStorage.setItem("manual-author", v); }] as const;
}

function PendingForm({ accounts }: { accounts: MasterAccount[] }) {
  const { data } = useSuspenseQuery(pendingQuery);
  const qc = useQueryClient();
  const add = useServerFn(addPending);
  const [author, setAuthor] = useAuthor();
  const [time, setTime] = useState("");
  const [account, setAccount] = useState("");
  const [type, setType] = useState("อื่นๆ");
  const [detail, setDetail] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accounts.some((a) => a.name === account)) { toast.error("เลือกบัญชีจากรายการ"); return; }
    setBusy(true);
    try {
      const r = await add({ data: { author, time: time || undefined, account, type, detail, amount: Number(amount) } });
      toast.success("ลงค่าคงค้างแล้ว", { description: `${r.tab} แถว ${r.row}` });
      setDetail(""); setAmount(""); setTime("");
      qc.invalidateQueries({ queryKey: ["pending"] });
    } catch (err: any) { toast.error(err.message); } finally { setBusy(false); }
  };
  return (
    <>
      <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="grid gap-3 sm:grid-cols-6">
          <div className="sm:col-span-2"><Field label="ผู้ทำรายการ" col="N"><input required value={author} onChange={(e) => setAuthor(e.target.value)} className={inp} /></Field></div>
          <div className="sm:col-span-1"><Field label="เวลา" col="O"><input type="time" value={time} onChange={(e) => setTime(e.target.value)} placeholder={nowHM()} className={inp} /></Field></div>
          <div className="sm:col-span-3"><Field label="บัญชี" col="P"><AccountSelect accounts={accounts} value={account} onChange={setAccount} /></Field></div>
          <div className="sm:col-span-2"><Field label="รายการ" col="Q"><input value={type} onChange={(e) => setType(e.target.value)} className={inp} /></Field></div>
          <div className="sm:col-span-2"><Field label="รายละเอียด" col="R"><input required value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="เช่น ซื้อผัดไท" className={inp} /></Field></div>
          <div className="sm:col-span-2"><Field label="ยอดเงิน" col="S"><input required type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inp} font-mono`} /></Field></div>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">เวลาว่างไว้ = เวลาปัจจุบัน · ยอดจะลงเป็นค่าติดลบ</p>
        <button disabled={busy} className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy && <Loader2 size={16} className="animate-spin" />}บันทึกค่าคงค้าง</button>
      </form>
      <section className="mt-4 rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-2 font-display font-semibold">ค่าคงค้างในแท็บ {data.tab} ({data.items.length})</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1.5">แถว</th><th>N ผู้ทำ</th><th>O เวลา</th><th>P บัญชี</th><th>Q รายการ</th><th>R รายละเอียด</th><th className="text-right">S ยอด</th></tr></thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.row} className="border-t border-border">
                  <td className="py-1.5 font-mono text-muted-foreground">{r.row}</td><td>{r.author}</td><td className="font-mono">{r.time}</td><td>{r.account}</td><td>{r.type}</td><td>{r.detail}</td><td className="text-right font-mono">{r.amount}</td>
                </tr>
              ))}
              {!data.items.length && <tr><td colSpan={7} className="py-4 text-center text-muted-foreground">ยังไม่มีรายการ</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function MoveForm({ kind, accounts }: { kind: "withdraw" | "transfer"; accounts: MasterAccount[] }) {
  const qc = useQueryClient();
  const save = useServerFn(saveManual);
  const [author, setAuthor] = useAuthor();
  const [time, setTime] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  const [fee, setFee] = useState("");
  const [busy, setBusy] = useState(false);
  const known = (n: string) => accounts.some((a) => a.name === n);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!known(from) || (kind === "transfer" && !known(to))) { toast.error("เลือกบัญชีจากรายการ"); return; }
    setBusy(true);
    try {
      const r = await save({ data: { kind, from, to: kind === "transfer" ? to : undefined, amount: Number(amount), fee: fee ? Number(fee) : undefined, time: time || undefined, author } });
      toast.success(kind === "withdraw" ? "บันทึกกดเงินแล้ว" : "บันทึกย้ายเงินแล้ว", { description: `${r.tab} แถว ${r.row}` });
      setAmount(""); setFee(""); setTime("");
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    } catch (err: any) { toast.error(err.message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="ผู้ทำรายการ"><input required value={author} onChange={(e) => setAuthor(e.target.value)} className={inp} /></Field>
        <Field label="เวลา (ว่าง = ตอนนี้)"><input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inp} /></Field>
        <Field label={kind === "withdraw" ? "บัญชีที่กดเงิน" : "บัญชีต้นทาง"}><AccountSelect accounts={accounts} value={from} onChange={setFrom} /></Field>
        {kind === "transfer" && <Field label="บัญชีปลายทาง"><AccountSelect accounts={accounts} value={to} onChange={setTo} /></Field>}
        <Field label="ยอดเงิน"><input required type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inp} font-mono`} /></Field>
        <Field label="ค่าธรรมเนียม (ถ้ามี)"><input type="number" min="0" step="0.01" value={fee} onChange={(e) => setFee(e.target.value)} className={`${inp} font-mono`} /></Field>
      </div>
      <button disabled={busy} className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy && <Loader2 size={16} className="animate-spin" />}{kind === "withdraw" ? "บันทึกกดเงิน" : "บันทึกย้ายเงิน"}</button>
    </form>
  );
}
