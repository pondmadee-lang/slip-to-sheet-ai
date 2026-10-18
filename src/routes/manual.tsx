import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Suspense, useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowRightLeft, Banknote, ClipboardList, Loader2, Pencil, Trash2, X } from "lucide-react";
import { addPending, deleteManual, deletePendingRow, editManual, editPendingRow, getDashboard, getPending, listManual, saveManual } from "@/lib/slip.functions";
import { amtOf, amtTone, toNum } from "@/lib/ledger";
import { CREDIT_CUT, FLOATING_ACCOUNT, FLOATING_DEPOSIT, floatingTotal } from "@/lib/pending";
import type { MasterAccount } from "@/lib/ledger";
import { Nav } from "@/components/Nav";
import { PageSticker } from "@/components/PageSticker";
import { Button } from "@/components/ui/button";

const dashQuery = queryOptions({ queryKey: ["dashboard", ""], queryFn: () => getDashboard({ data: { tab: "" } }), staleTime: 60_000, retry: false });
const manualQuery = (tab = "") => queryOptions({ queryKey: ["manual", tab], queryFn: () => listManual({ data: { tab } }), staleTime: 30_000, retry: false });
const pendingQuery = (tab = "") => queryOptions({ queryKey: ["pending", tab], queryFn: () => getPending({ data: { tab } }), staleTime: 30_000, retry: false });

export const Route = createFileRoute("/manual")({
  head: () => ({
    meta: [
      { title: "ลงรายการทั้งหมด — ตารางเทพ" },
      { name: "description", content: "ลงฝากลอย ค่าคงค้าง กดเงิน และย้ายเงินแบบไม่มีสลิปลงตารางเทพจากหน้าเว็บ" },
      { property: "og:title", content: "ลงรายการทั้งหมด — ตารางเทพ" },
      { property: "og:description", content: "บันทึกฝากลอย ค่าคงค้าง กดเงิน และย้ายเงินในตารางเทพ" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(dashQuery), context.queryClient.ensureQueryData(pendingQuery()), context.queryClient.ensureQueryData(manualQuery())]),
  component: ManualPage,
});

const inp = "h-11 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring";
const nowHM = () => new Date().toLocaleTimeString("en-GB", { timeZone: "Asia/Bangkok", hour: "2-digit", minute: "2-digit" });
const TABS = [
  { k: "pending", label: "ค่าคงค้าง", sub: "ช่อง N–S", icon: ClipboardList },
  { k: "floating", label: "ฝากลอย", sub: "ยอด +", icon: Banknote },
  { k: "creditCut", label: "ตัดเครดิต", sub: "ไม่เข้าบัญชี", icon: Banknote },
  { k: "withdraw", label: "กดเงิน", sub: "ช่อง A–L", icon: Banknote },
  { k: "transfer", label: "ย้ายเงิน", sub: "ไม่มีสลิป", icon: ArrowRightLeft },
] as const;

function Field({ label, col, children }: { label: string; col?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">{col && <span className="rounded bg-secondary px-1.5 font-mono text-[calc((10px+5pt)*var(--font-scale,1))] text-foreground">{col}</span>}{label}</span>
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
  const [day, setDay] = useState("");
  const shown = day || data.realToday;
  const days = data.tabs.includes(data.realToday) ? data.tabs : [...data.tabs, data.realToday];
  return (
    <div className="mx-auto max-w-4xl px-4 pb-16 pt-6 sm:px-6">
      <Nav />
      <div className="flex items-center justify-between gap-3"><h1 className="font-display text-3xl font-bold">ลงรายการทั้งหมด</h1><PageSticker name="cat" className="rotate-6" /></div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        ลงในแท็บ
        <select aria-label="เลือกวัน" value={shown} onChange={(e) => setDay(e.target.value === data.realToday ? "" : e.target.value)} className="h-9 rounded-lg border border-input bg-card px-2 font-mono text-foreground">
          {days.map((t) => <option key={t} value={t}>{t}{t === data.realToday ? " (วันนี้)" : ""}</option>)}
        </select>
        {day && <button type="button" onClick={() => setDay("")} className="rounded-full bg-primary/15 px-2 py-0.5 text-xs text-primary">กลับวันนี้</button>}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-2 lg:grid-cols-5">
        {TABS.map(({ k, label, sub, icon: I }) => (
          <Button variant="outline" key={k} onClick={() => setTab(k)} className={`h-auto flex-col items-start whitespace-normal rounded-xl border p-3 text-left transition ${tab === k ? "border-primary bg-primary text-primary-foreground shadow-md hover:bg-primary hover:text-primary-foreground" : "border-border bg-card hover:border-primary/50"}`}>
            <I size={18} />
            <p className="mt-2 text-sm font-semibold">{label}</p>
            <p className={`text-[calc((11px+5pt)*var(--font-scale,1))] ${tab === k ? "text-inherit" : "text-muted-foreground"}`}>{sub}</p>
          </Button>
        ))}
      </div>
      <div className="mt-4">
        <Suspense fallback={<Loader2 className="mx-auto animate-spin" />}>{tab === "pending" || tab === "floating" || tab === "creditCut" ? <PendingForm key={tab + day} day={day} accounts={data.accounts} special={tab === "floating" ? FLOATING_DEPOSIT : tab === "creditCut" ? CREDIT_CUT : undefined} /> : <MoveForm key={tab + day} day={day} kind={tab} accounts={data.accounts} />}</Suspense>
      </div>
      <div className="mt-8 flex justify-start pl-4"><PageSticker name="shark" className="-rotate-6" /></div>
    </div>
  );
}

function useAuthor() {
  const [author, set] = useState("");
  useEffect(() => { set(localStorage.getItem("manual-author") ?? ""); }, []);
  return [author, (v: string) => { set(v); localStorage.setItem("manual-author", v); }] as const;
}

function PendingForm({ accounts, day, special }: { accounts: MasterAccount[]; day: string; special?: string | undefined }) {
  const floating = !!special;
  const { data } = useSuspenseQuery(pendingQuery(day));
  const qc = useQueryClient();
  const add = useServerFn(addPending);
  const edit = useServerFn(editPendingRow);
  const del = useServerFn(deletePendingRow);
  const [editing, setEditing] = useState<(typeof data.items)[number] | null>(null);
  const [author, setAuthor] = useAuthor();
  const [time, setTime] = useState("");
  const [account, setAccount] = useState("");
  const [type, setType] = useState(special ?? "อื่นๆ");
  const [detail, setDetail] = useState("");
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const positiveOnly = floating || type.trim() === FLOATING_DEPOSIT;
  const isCut = special === CREDIT_CUT;
  const label = special ?? "ค่าคงค้าง";
  const rows = data.items.filter((r) => special ? r.type.trim() === special : r.type.trim() !== FLOATING_DEPOSIT && r.type.trim() !== CREDIT_CUT);
  const floatSum = floatingTotal(rows.map((r) => ({ type: r.type, amount: r.amount })), special ?? FLOATING_DEPOSIT);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const acct = isCut ? CREDIT_CUT : floating ? FLOATING_ACCOUNT : account;
    if (!floating && !accounts.some((a) => a.name === acct)) { toast.error("เลือกบัญชีจากรายการ"); return; }
    if (positiveOnly && Number(amount) <= 0) { toast.error(`ยอด${label}ให้ใส่เป็นบวก`); return; }
    setBusy(true);
    try {
      const r = editing
        ? await edit({ data: { tab: data.tab, row: editing.row, expect: expectOf(editing.author, editing.account, editing.amount), author, time: time || editing.time, account: acct, type, detail, amount: Number(amount) } })
        : await add({ data: { author, time: time || undefined, account: acct, type, detail, amount: Number(amount), tab: day || undefined } });
      toast.success(editing ? `แก้ไข${label}แล้ว` : `ลง${label}แล้ว`, { description: `${r.tab} แถว ${r.row}` });
      setDetail(""); setAmount(""); setTime(""); setEditing(null);
      qc.invalidateQueries({ queryKey: ["pending"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["daySummary"] });
      qc.invalidateQueries({ queryKey: ["monthly"] });
    } catch (err: any) { toast.error(err.message); } finally { setBusy(false); }
  };
  return (
    <>
      {floating && <div className={`mb-4 rounded-2xl border p-4 ${isCut ? "border-destructive/40 bg-destructive/10" : "border-success/40 bg-success/10"}`}><p className="text-sm text-muted-foreground">ยอดรวม{label} · {data.tab} ({floatSum.count} รายการ){isCut ? " · หักออกจากยอดสุทธิ" : " · บวกเข้ายอดสุทธิ"}</p><p className={`font-mono text-2xl font-semibold ${isCut ? "text-destructive" : "text-success"}`}>{isCut ? "−" : "+"}{floatSum.total.toLocaleString("th-TH", { minimumFractionDigits: 2 })}</p></div>}
      <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-6">
          <div className="sm:col-span-2"><Field label="ผู้ทำรายการ" col="N"><input required value={author} onChange={(e) => setAuthor(e.target.value)} className={inp} /></Field></div>
          <div className="sm:col-span-1"><Field label="เวลา" col="O"><input type="time" value={time} onChange={(e) => setTime(e.target.value)} placeholder={nowHM()} className={inp} /></Field></div>
          <div className="sm:col-span-3"><Field label="บัญชี" col="P">{floating ? <input value={`${isCut ? CREDIT_CUT : FLOATING_ACCOUNT} (ไม่เข้าบัญชีใด)`} readOnly className={`${inp} text-muted-foreground`} /> : <AccountSelect accounts={accounts} value={account} onChange={setAccount} />}</Field></div>
          <div className="sm:col-span-2"><Field label="รายการ" col="Q"><input value={type} readOnly={floating} onChange={(e) => setType(e.target.value)} className={inp} /></Field></div>
          <div className="sm:col-span-2"><Field label="รายละเอียด" col="R"><input required value={detail} onChange={(e) => setDetail(e.target.value)} placeholder={floating ? `รายละเอียด${label}` : "เช่น ซื้อผัดไท"} className={inp} /></Field></div>
          <div className="sm:col-span-2"><Field label={positiveOnly ? `ยอด${label} (+)` : "ยอดเงิน (+ / −)"} col="S"><input required aria-label={floating ? `ยอด${label}` : "ยอดคงค้าง"} type="text" inputMode={positiveOnly ? "decimal" : "text"} value={amount} onChange={(e) => setAmount(e.target.value)} pattern={positiveOnly ? "[+]?[0-9]+([.][0-9]{1,2})?" : "[+-]?[0-9]+([.][0-9]{1,2})?"} className={`${inp} font-mono`} /></Field></div>
        </div>
        <p className="mt-2 text-xs text-muted-foreground">{editing ? `กำลังแก้ไขแถว ${editing.row}` : ""}</p>
        <div className="mt-3 flex gap-2">
          <Button type="submit" disabled={busy || !Number.isFinite(Number(amount)) || Number(amount) === 0 || (positiveOnly && Number(amount) < 0) || Math.abs(Number(amount)) > 100_000_000} className="h-11 flex-1">{busy && <Loader2 size={16} className="animate-spin" />}{editing ? `บันทึกการแก้ไขแถว ${editing.row}` : `บันทึก${label}`}</Button>
          {editing && <Button variant="outline" type="button" onClick={() => { setEditing(null); setDetail(""); setAmount(""); setTime(""); }} className="h-11"><X size={14} />ยกเลิก</Button>}
        </div>
      </form>
      <section className="mt-4 rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-2 font-display font-semibold">{label}ในแท็บ {data.tab} ({rows.length})</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1.5">แถว</th><th>N ผู้ทำ</th><th>O เวลา</th><th>P บัญชี</th><th>Q รายการ</th><th>R รายละเอียด</th><th className="text-right">S ยอด</th><th /></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.row} className="border-t border-border">
                  <td className="py-1.5 font-mono text-muted-foreground">{r.row}</td><td>{r.author}</td><td className="font-mono">{r.time}</td><td>{r.account}</td><td>{r.type}</td><td>{r.detail}</td><td className={`text-right font-mono ${amtTone(amtOf(r.amount) ?? 0)}`}>{r.amount}</td>
                  <td className="whitespace-nowrap pl-2 text-right">
                    <RowActions disabled={busy} onEdit={() => { setEditing(r); setAuthor(r.author); setTime(r.time); setAccount(r.account); setType(r.type || "อื่นๆ"); setDetail(r.detail); setAmount(String(toNum(r.amount))); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                      onDelete={async () => {
                        if (!confirm(`ลบ${label}แถว ${r.row} (${r.account} ${r.amount})?`)) return;
                        setBusy(true);
                        try { await del({ data: { tab: data.tab, row: r.row, expect: expectOf(r.author, r.account, r.amount) } }); toast.success("ลบแล้ว"); qc.invalidateQueries({ queryKey: ["pending"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); qc.invalidateQueries({ queryKey: ["daySummary"] }); qc.invalidateQueries({ queryKey: ["monthly"] }); }
                        catch (err: any) { toast.error(err.message); } finally { setBusy(false); }
                      }} />
                  </td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={8} className="py-4 text-center text-muted-foreground">ยังไม่มีรายการ</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

type ManualItem = Awaited<ReturnType<typeof listManual>>["items"][number];

function MoveForm({ kind, accounts, day }: { kind: "withdraw" | "transfer"; accounts: MasterAccount[]; day: string }) {
  const qc = useQueryClient();
  const { data: list } = useSuspenseQuery(manualQuery(day));
  const save = useServerFn(saveManual);
  const edit = useServerFn(editManual);
  const del = useServerFn(deleteManual);
  const [editing, setEditing] = useState<ManualItem | null>(null);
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
      const payload = { kind, from, to: kind === "transfer" ? to : undefined, amount: Number(amount), fee: fee ? Number(fee) : undefined, author };
      const r = editing
        ? await edit({ data: { ...payload, tab: list.tab, row: editing.row, expect: expectOf(editing.author, editing.from, editing.out), time: time || editing.time } })
        : await save({ data: { ...payload, time: time || undefined, tab: day || undefined } });
      toast.success(editing ? "แก้ไขแล้ว" : kind === "withdraw" ? "บันทึกกดเงินแล้ว" : "บันทึกย้ายเงินแล้ว", { description: `${r.tab} แถว ${r.row}` });
      setAmount(""); setFee(""); setTime(""); setEditing(null);
      qc.invalidateQueries({ queryKey: ["dashboard"] }); qc.invalidateQueries({ queryKey: ["manual"] });
    } catch (err: any) { toast.error(err.message); } finally { setBusy(false); }
  };
  const rows = list.items.filter((r) => r.type === (kind === "withdraw" ? "กดเงิน" : "ย้ายเงิน"));
  return (
    <>
    <form onSubmit={submit} className="rounded-2xl border border-border bg-card p-4 shadow-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="ผู้ทำรายการ"><input required value={author} onChange={(e) => setAuthor(e.target.value)} className={inp} /></Field>
        <Field label="เวลา (ว่าง = ตอนนี้)"><input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={inp} /></Field>
        <Field label={kind === "withdraw" ? "บัญชีที่กดเงิน" : "บัญชีต้นทาง"}><AccountSelect accounts={accounts} value={from} onChange={setFrom} /></Field>
        {kind === "transfer" && <Field label="บัญชีปลายทาง"><AccountSelect accounts={accounts} value={to} onChange={setTo} /></Field>}
        <Field label="ยอดเงิน"><input required type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} className={`${inp} font-mono`} /></Field>
        <Field label="ค่าธรรมเนียม (ถ้ามี)"><input type="number" min="0" step="0.01" value={fee} onChange={(e) => setFee(e.target.value)} className={`${inp} font-mono`} /></Field>
      </div>
      <div className="mt-4 flex gap-2">
        <button disabled={busy} className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-primary text-sm font-semibold text-primary-foreground disabled:opacity-50">{busy && <Loader2 size={16} className="animate-spin" />}{editing ? `บันทึกการแก้ไขแถว ${editing.row}` : kind === "withdraw" ? "บันทึกกดเงิน" : "บันทึกย้ายเงิน"}</button>
        {editing && <button type="button" onClick={() => { setEditing(null); setAmount(""); setFee(""); setTime(""); }} className="flex h-11 items-center gap-1 rounded-xl border border-border px-4 text-sm"><X size={14} />ยกเลิก</button>}
      </div>
      {editing && <p className="mt-2 text-xs text-muted-foreground">กำลังแก้ไขแถว {editing.row} · เวลาว่างไว้ = เวลาเดิม</p>}
    </form>
    <section className="mt-4 rounded-2xl border border-border bg-card p-4">
      <h2 className="mb-2 font-display font-semibold">{kind === "withdraw" ? "กดเงิน" : "ย้ายเงิน"}ที่บันทึกด้วยมือ แท็บ {list.tab} ({rows.length})</h2>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1.5">แถว</th><th>ผู้ทำ</th><th>เวลา</th><th>บัญชี</th>{kind === "transfer" && <th>ปลายทาง</th>}<th className="text-right">ยอด</th><th className="text-right">ค่าธรรมเนียม</th><th>สถานะ</th><th /></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.row} className="border-t border-border">
                <td className="py-1.5 font-mono text-muted-foreground">{r.row}</td><td>{r.author}</td><td className="font-mono">{r.time}</td><td>{r.from}</td>{kind === "transfer" && <td>{r.to}</td>}
                <td className={`text-right font-mono ${amtTone(amtOf(r.out) ?? 0)}`}>{r.out}</td><td className={`text-right font-mono ${amtTone(amtOf(r.fee) ?? 0)}`}>{r.fee}</td><td>{r.status}</td>
                <td className="whitespace-nowrap pl-2 text-right">
                  <RowActions disabled={busy} onEdit={() => { setEditing(r); setAuthor(r.author); setTime(r.time); setFrom(r.from); setTo(r.to); setAmount(String(Math.abs(toNum(r.out)))); setFee(toNum(r.fee) ? String(Math.abs(toNum(r.fee))) : ""); window.scrollTo({ top: 0, behavior: "smooth" }); }}
                    onDelete={async () => {
                      if (!confirm(`ลบรายการแถว ${r.row} (${r.from} ${r.out})? แถวด้านล่างจะเลื่อนขึ้นมาแทน`)) return;
                      setBusy(true);
                      try { await del({ data: { tab: list.tab, row: r.row, expect: expectOf(r.author, r.from, r.out) } }); toast.success("ลบแล้ว"); qc.invalidateQueries({ queryKey: ["manual"] }); qc.invalidateQueries({ queryKey: ["dashboard"] }); }
                      catch (err: any) { toast.error(err.message); } finally { setBusy(false); }
                    }} />
                </td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={9} className="py-4 text-center text-muted-foreground">ยังไม่มีรายการ</td></tr>}
          </tbody>
        </table>
      </div>
    </section>
    </>
  );
}

const expectOf = (author: string, from: string, amount: string | number) => ({ author, from, amount: toNum(amount) });

function RowActions({ onEdit, onDelete, disabled }: { onEdit: () => void; onDelete: () => void; disabled?: boolean }) {
  return (
    <span className="inline-flex gap-1">
      <button type="button" disabled={disabled} onClick={onEdit} aria-label="แก้ไข" className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs hover:bg-secondary disabled:opacity-50"><Pencil size={12} />แก้ไข</button>
      <button type="button" disabled={disabled} onClick={onDelete} aria-label="ลบ" className="inline-flex items-center gap-1.5 rounded-lg border border-destructive bg-destructive font-medium text-destructive-foreground shadow-sm hover:opacity-90 disabled:opacity-50 px-3 py-1 text-xs"><Trash2 size={14} />ลบ</button>
    </span>
  );
}
