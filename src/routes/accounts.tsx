import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Loader2, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { getDashboard } from "@/lib/slip.functions";
import { addAccount, deleteAccount, updateAccount, restoreClosedAccount, deactivateAccount } from "@/lib/admin.functions";
import { closedAccountKey, type ClosedAccount } from "@/lib/closed-accounts";
import { amtTone, fmtBaht, type MasterAccount } from "@/lib/ledger";
import { bankClass } from "@/lib/bankStyle";
import { ACCOUNT_BANKS as BANKS } from "@/lib/account-input";
import { AccountLimitsImport } from "@/components/AccountLimitsImport";
import { accountLimitUsage } from "@/lib/account-limits";
import { Nav } from "@/components/Nav";
import { PageSticker } from "@/components/PageSticker";
import { DeactivateAccountButton } from "@/components/DeactivateAccountButton";

const dashQuery = queryOptions({ queryKey: ["dashboard"], queryFn: () => getDashboard(), staleTime: 60_000, refetchInterval: 60_000, retry: false });

export const Route = createFileRoute("/accounts")({
  head: () => ({
    meta: [
      { title: "จัดการบัญชี — ตารางเทพ" },
      { name: "description", content: "เพิ่ม แก้ไข และลบบัญชีในคอลัมน์ U ของแท็บต้นฉบับและแท็บวันนี้ โดยไม่ต้องเปิดชีต" },
      { property: "og:title", content: "จัดการบัญชี — ตารางเทพ" },
      { property: "og:description", content: "เพิ่ม แก้ไข ลบบัญชีในตารางเทพจากหน้าเว็บ" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(dashQuery),
  component: AccountsPage,
});

const inp = "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring";
const personOf = (a: MasterAccount) => a.name.replace(/\s+(KBANK|SCB|KTB|BBL|GSB|TTB|BAY|BAAC|KKP|CIMBT|TISCO|UOB|LHBANK|GHB|PROMPTPAY|TRUE)(\s+\d+)?\s*$/i, "").trim();

function AccountsPage() {
  const { data } = useSuspenseQuery(dashQuery);
  const qc = useQueryClient();
  const deactivate = useServerFn(deactivateAccount);
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["dashboard"] }); void qc.invalidateQueries({ queryKey: ["daySummary"] }); };
  const [q, setQ] = useState("");
  const [bank, setBank] = useState("ทั้งหมด");
  const [editing, setEditing] = useState<MasterAccount | null>(null);
  const [adding, setAdding] = useState(false);
  const usedToday = useMemo(() => new Set(data.transactions.flatMap((t) => [t.from, t.to])), [data.transactions]);
  const list = data.accounts.filter((a) => (bank === "ทั้งหมด" || a.bank === bank) && (!q || a.name.toLowerCase().includes(q.toLowerCase())));

  return (
    <div className="w-full px-4 pb-16 pt-6 sm:px-6">
      <Nav />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-3"><h1 className="font-display text-3xl font-bold">จัดการบัญชี</h1><PageSticker name="sheikh" className="rotate-6" /></div>
          <p className="mt-1 text-sm text-muted-foreground">แก้ในแท็บ ต้นฉบับ{data.hasToday ? ` และ ${data.today}` : ""} พร้อมกัน · {data.accounts.length} บัญชี</p>
        </div>
        <button onClick={() => { setAdding(true); setEditing(null); }} className="flex h-10 items-center gap-1 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground"><Plus size={16} />เพิ่มบัญชี</button>
        <AccountLimitsImport accounts={data.accounts} onDone={refresh} />
      </div>

      {(adding || editing) && <AccountForm key={editing?.name ?? "new"} account={editing} onClose={() => { setAdding(false); setEditing(null); }} onDone={refresh} />}

      <section className="rounded-2xl border border-border bg-card p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex flex-1 items-center gap-2 rounded-lg border border-input px-3"><Search size={14} className="text-muted-foreground" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาชื่อหรือเลขบัญชี" className="h-9 flex-1 bg-transparent text-sm outline-none" /></div>
          {["ทั้งหมด", ...BANKS].map((b) => (
            <button key={b} onClick={() => setBank(b)} className={`rounded-full border px-3 py-1 text-xs ${b === "ทั้ งหมด" ? (bank === b ? "border-primary bg-primary text-primary-foreground" : "border-border") : `${bankClass(b)} ${bank === b ? "bank-chip-on" : "bank-chip"}`}`}>{b}</button>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2">แถว</th><th>บัญชี</th><th>ธนาคาร</th><th>เลขบัญชี</th><th className="text-right">วงเงิน</th><th className="text-right">วันนี้ใช้ไป</th><th /></tr></thead>
            <tbody>
              {list.map((a) => {
                const { used, limit } = accountLimitUsage(a);
                return (
                <tr key={a.row} className={`border-t border-border ${bankClass(a.bank)} bank-row`}>
                  <td className="py-2 font-mono text-muted-foreground">U{a.row}</td>
                  <td className="bank-text">{personOf(a)}</td>
                  <td><span className="bank-chip rounded px-1.5 py-px text-xs font-semibold">{a.bank}</span></td>
                  <td className="font-mono">{a.number || "—"}</td>
                  <td className="text-right font-mono text-muted-foreground">{limit === null ? "ยังไม่กำหนด" : fmtBaht(limit)}</td>
                  <td className={`text-right font-mono ${amtTone(used)}`}>{fmtBaht(used)}</td>
                  <td className="whitespace-nowrap pl-2 text-right">
                    <button onClick={() => { setEditing(a); setAdding(false); }} aria-label="แก้ไข" className="rounded p-1.5 hover:bg-accent"><Pencil size={14} /></button>
                    <DeactivateAccountButton name={a.name} net={a.net} disabled={!data.hasToday} onConfirm={async () => {
                      await deactivate({ data: { name: a.name, bank: a.bank as (typeof BANKS)[number], day: data.today, expectedNet: a.net } });
                      toast.success("ย้ายไปบัญชีปิดใช้งานแล้ว", { description: "เก็บยอดสุทธิไว้ และเอาออกจากตารางวันนี้กับต้นฉบับแล้ว" });
                      refresh();
                    }} />
                    <DeleteButton account={a} usedToday={usedToday.has(a.name)} onDone={refresh} />
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
      <section aria-label="บัญชีปิดใช้งาน" className="mt-6 rounded-2xl border border-border bg-card p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-display text-xl font-bold">บัญชีปิดใช้งาน</h2><p className="mt-1 text-sm text-muted-foreground">{data.closedAccounts.length} บัญชี · แยกจากบัญชีหลัก และรวมสุทธิตั้งแต่วันที่ปิดใช้งาน</p></div><p className="font-mono text-xl font-bold">{fmtBaht(data.closedAccounts.reduce((n, a) => n + Math.round(a.net * 100), 0) / 100)} ฿</p></div>
        <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2">บัญชี</th><th>ธนาคาร</th><th>เริ่มรวมวันที่</th><th className="text-right">เงินสุทธิ</th><th className="text-right">นำกลับมาใช้งาน</th></tr></thead><tbody>{data.closedAccounts.map((a) => <tr key={closedAccountKey(a)} className={`border-t border-border ${bankClass(a.bank)} bank-row`}><td className="py-2 bank-text">{a.displayName}</td><td><span className="bank-chip rounded px-1.5 py-px text-xs">{a.bank}</span></td><td className="font-mono">{a.closedOn}</td><td className={`text-right font-mono ${amtTone(a.net)}`}>{fmtBaht(a.net)}</td><td className="py-2 pl-4 text-right"><RestoreClosedButton account={a} onDone={refresh} /></td></tr>)}</tbody></table></div>
        {!data.closedAccounts.length && <p className="py-4 text-sm text-muted-foreground">ยังไม่มีบัญชีปิดใช้งาน</p>}
      </section>
      <div className="mt-8 flex justify-start pl-4"><PageSticker name="money" className="-rotate-6" /></div>
    </div>
  );
}

function RestoreClosedButton({ account, onDone }: { account: ClosedAccount; onDone: () => void }) {
  const restore = useServerFn(restoreClosedAccount);
  const [open, setOpen] = useState(false);
  const [number, setNumber] = useState(account.number);
  const [busy, setBusy] = useState(false);
  const valid = /^[\d\s-]+$/.test(number) && /^\d{6,20}$/.test(number.replace(/[\s-]/g, ""));
  if (!open) return <button onClick={() => setOpen(true)} className="whitespace-nowrap rounded-lg border border-input px-3 py-2 text-xs hover:bg-accent">นำกลับมาใช้งาน</button>;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    try {
      const r = await restore({ data: { key: closedAccountKey(account), closedOn: account.closedOn, number } });
      toast.success("นำบัญชีกลับมาใช้งานแล้ว", { description: r.name });
      onDone(); setOpen(false);
    } catch (err: unknown) { toast.error(err instanceof Error ? err.message : "นำบัญชีกลับไม่สำเร็จ"); }
    finally { setBusy(false); }
  };
  return <form onSubmit={submit} className="ml-auto w-64 space-y-2 text-left">
    <label className="block text-xs text-muted-foreground">เลขบัญชี (จำเป็น)<input required inputMode="numeric" autoComplete="off" pattern="[0-9 -]{6,40}" maxLength={40} value={number} readOnly={!!account.number} disabled={busy} onChange={(e) => setNumber(e.target.value)} aria-label={`เลขบัญชีสำหรับนำกลับ ${account.displayName}`} placeholder="กรอกเลขบัญชีก่อนนำกลับ" className={`${inp} mt-1 font-mono`} /></label>
    <p className="text-xs text-muted-foreground">สุทธิ {fmtBaht(account.net)} ฿ จะย้ายกลับบัญชีหลักโดยไม่นับซ้ำ{account.number ? " · ใช้เลขบัญชีเดิม" : ""}</p>
    <div className="flex gap-2"><button type="submit" disabled={!valid || busy} className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-primary px-3 py-2 text-xs text-primary-foreground disabled:bg-secondary disabled:text-muted-foreground">{busy && <Loader2 size={12} className="animate-spin" />}ยืนยันนำกลับ</button><button type="button" disabled={busy} onClick={() => setOpen(false)} className="rounded-lg border border-input px-3 py-2 text-xs">ยกเลิก</button></div>
  </form>;
}

function AccountForm({ account, onClose, onDone }: { account: MasterAccount | null; onClose: () => void; onDone: () => void }) {
  const add = useServerFn(addAccount);
  const upd = useServerFn(updateAccount);
  const [original] = useState(account);
  const [person, setPerson] = useState(account ? personOf(account) : "");
  const [bank, setBank] = useState<(typeof BANKS)[number]>((BANKS as readonly string[]).includes(account?.bank ?? "") ? (account?.bank as (typeof BANKS)[number]) : "KBANK");
  const [number, setNumber] = useState(account?.number ?? "");
  const [dailyLimit, setDailyLimit] = useState(account?.limit == null ? "" : String(account.limit));
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const preview = [person.trim(), bank, number.replace(/\D/g, "")].filter(Boolean).join(" ");
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      if (account) { await upd({ data: { oldName: original!.name, snapshot: original!.mutationSnapshot ?? "", person, bank, number, dailyLimit: dailyLimit.trim() ? Number(dailyLimit) : undefined } }); toast.success("แก้ไขบัญชีแล้ว", { description: preview }); }
      else { const r = await add({ data: { person, bank, number, code: code || undefined } }); toast.success("เพิ่มบัญชีแล้ว", { description: `${r.name} · แถว U${r.row}` }); }
      onDone(); onClose();
    } catch (err: any) { toast.error(err.message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className={`mb-4 rounded-2xl border border-primary/40 bg-card p-4 bank-card ${bankClass(bank)}`}>
      <div className="mb-3 flex items-center justify-between"><h2 className="font-display font-semibold">{account ? "แก้ไขบัญชี" : "เพิ่มบัญชีใหม่"}</h2><div className="flex items-center gap-2"><span className={`${bankClass(bank)} bank-chip rounded px-2 py-0.5 text-xs font-semibold`}>{bank}</span><button type="button" onClick={onClose} aria-label="ปิด"><X size={16} /></button></div></div>
      <div className="grid gap-2 sm:grid-cols-4">
        <input required value={person} onChange={(e) => setPerson(e.target.value)} placeholder="ชื่อ" className={`${inp} ${bankClass(bank)} bank-field`} />
        <select value={bank} onChange={(e) => setBank(e.target.value as (typeof BANKS)[number])} className={`${inp} ${bankClass(bank)} bank-field`}>{BANKS.map((b) => <option key={b}>{b}</option>)}</select>
        <input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="เลขบัญชี" inputMode="numeric" className={`${inp} font-mono ${bankClass(bank)} bank-field`} />
        {account && <label className="text-xs text-muted-foreground">วงเงินต่อวัน (บาท)<input type="number" min="0.01" max="1000000000" step="0.01" value={dailyLimit} onChange={(e) => setDailyLimit(e.target.value)} placeholder="เช่น 50000" className={`${inp} mt-1 font-mono ${bankClass(bank)} bank-field`} /><span className="mt-1 block">กรอกวงเงินรวมใหม่ · เว้นว่างเพื่อไม่เปลี่ยนวงเงิน</span></label>}
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">จะบันทึกเป็น: <span className={`font-mono bank-text ${bankClass(bank)}`}>{preview || "—"}</span></p>
        <button disabled={busy || !person.trim()} className="flex h-10 items-center gap-1 rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground disabled:bg-secondary disabled:text-muted-foreground">{busy && <Loader2 size={14} className="animate-spin" />}บันทึก</button>
      </div>
    </form>
  );
}

function DeleteButton({ account, usedToday, onDone }: { account: MasterAccount; usedToday: boolean; onDone: () => void }) {
  const del = useServerFn(deleteAccount);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    const msg = `ลบบัญชี "${account.name}" ออกจากชีต?${usedToday ? "\n\n⚠️ บัญชีนี้มีรายการวันนี้อยู่ ยอดของรายการเหล่านั้นจะไม่ถูกนับในบัญชีใดเลย" : ""}`;
    if (!window.confirm(msg)) return;
    setBusy(true);
    try { await del({ data: { name: account.name, snapshot: account.mutationSnapshot ?? "" } }); toast.success("ลบบัญชีแล้ว", { description: account.name }); onDone(); }
    catch (e: any) { toast.error(e.message); } finally { setBusy(false); }
  };
  return <button onClick={run} disabled={busy} aria-label="ลบ" className="inline-flex items-center gap-1.5 rounded-lg border border-destructive bg-destructive-surface font-medium text-destructive-foreground shadow-sm hover:opacity-90 disabled:opacity-50 p-1.5">{busy ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}</button>;
}

