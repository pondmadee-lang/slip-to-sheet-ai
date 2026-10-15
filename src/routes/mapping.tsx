import { createFileRoute } from "@tanstack/react-router";
import { Nav } from "@/components/Nav";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Check, FlaskConical, Loader2, Search } from "lucide-react";
import { getDashboard, saveMapping } from "@/lib/slip.functions";
import { matchAccount, slipKeyFor, type MasterAccount } from "@/lib/ledger";

const dashQuery = queryOptions({ queryKey: ["dashboard"], queryFn: () => getDashboard(), staleTime: 60_000, retry: false });

export const Route = createFileRoute("/mapping")({
  head: () => ({
    meta: [
      { title: "Slip Mapping — ตารางเทพ" },
      { name: "description", content: "จัดการรหัส 4 ตัวของแต่ละบัญชี และทดสอบการจับคู่เลขบัญชีจากสลิป KBANK, SCB, KTB" },
      { property: "og:title", content: "Slip Mapping — ตารางเทพ" },
      { property: "og:description", content: "ผูกรหัส 4 ตัวกับบัญชีและทดสอบการจับคู่สลิป" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(dashQuery),
  component: MappingPage,
});

const kKey = (a: MasterAccount) => slipKeyFor(a.bank, a.number, "KBANK");
const oKey = (a: MasterAccount) => slipKeyFor(a.bank, a.number, "SCB");

function MappingPage() {
  const { data } = useSuspenseQuery(dashQuery);
  const [q, setQ] = useState("");
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return data.accounts.filter((a) => !s || a.name.toLowerCase().includes(s) || a.bank.toLowerCase().includes(s) || a.number.includes(s));
  }, [data.accounts, q]);
  const keyCount = useMemo(() => {
    const m = new Map<string, number>();
    for (const a of data.accounts) for (const k of [`K:${a.bank}:${kKey(a)}`, `O:${oKey(a)}`]) m.set(k, (m.get(k) ?? 0) + 1);
    return m;
  }, [data.accounts]);

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
      <Nav />
      <h1 className="font-display text-3xl font-bold">Slip Mapping</h1>
      <p className="mt-1 text-sm text-muted-foreground">ใช้ 5 ตัวท้ายของทุกบัญชี: สลิปจากกสิกร ใช้ 4 ตัวหน้า (xxx-x-x####-x) · สลิปจาก SCB / KTB / อื่นๆ และคำสั่งด่วน ใช้ 4 ตัวท้าย · รหัสซ้ำแต่คนละธนาคาร ระบบแยกให้เอง</p>

      <Simulator accounts={data.accounts} />

      <section className="mt-6 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-input px-3">
          <Search size={14} className="text-muted-foreground" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ค้นหาชื่อ ธนาคาร หรือเลขบัญชี" className="h-9 flex-1 bg-transparent text-sm outline-none" />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr><th className="py-2">แถว</th><th>บัญชี</th><th>ธนาคาร</th><th>5 ตัวท้าย</th><th>สลิปกสิกร</th><th>สลิปอื่น / คำสั่งด่วน</th></tr>
            </thead>
            <tbody>
              {rows.map((a) => {
                const dupK = (keyCount.get(`K:${a.bank}:${kKey(a)}`) ?? 0) > 1;
                const dupO = (keyCount.get(`O:${oKey(a)}`) ?? 0) > 1;
                const tag = <span className="ml-2 rounded bg-destructive/20 px-1.5 text-xs text-destructive">ซ้ำ — รอตรวจ</span>;
                return (
                  <tr key={a.row} className="border-t border-border">
                    <td className="py-2 font-mono text-muted-foreground">U{a.row}</td>
                    <td>{a.name}</td>
                    <td>{a.bank}</td>
                    <td className="font-mono text-muted-foreground">{a.number.slice(-5) || "—"}</td>
                    <td className="font-mono">{kKey(a) ? `xxx-x-x${kKey(a)}-x` : "—"}{dupK && tag}</td>
                    <td className="font-mono">{oKey(a) ? `xxx-xxx-${oKey(a)}` : "—"}{dupO && tag}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function CodeEditor({ account }: { account: MasterAccount }) {
  const save = useServerFn(saveMapping);
  const qc = useQueryClient();
  const [v, setV] = useState(account.code ?? "");
  const [busy, setBusy] = useState(false);
  const changed = v !== (account.code ?? "");
  const submit = async () => {
    if (v && !/^\d{4}$/.test(v)) { toast.error("รหัสต้องเป็นตัวเลข 4 หลัก"); return; }
    setBusy(true);
    try {
      await save({ data: { name: account.name, code: v } });
      toast.success("บันทึกรหัสแล้ว");
      await qc.invalidateQueries({ queryKey: ["dashboard"] });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="flex items-center gap-1">
      <input value={v} maxLength={4} inputMode="numeric" onChange={(e) => setV(e.target.value.replace(/\D/g, ""))} className="h-8 w-20 rounded-md border border-input bg-background px-2 font-mono outline-none focus:ring-2 focus:ring-ring" />
      {changed && (
        <button onClick={submit} disabled={busy} aria-label="บันทึกรหัส" className="grid h-8 w-8 place-items-center rounded-md bg-primary text-primary-foreground">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
        </button>
      )}
    </div>
  );
}

function Simulator({ accounts }: { accounts: MasterAccount[] }) {
  const [bank, setBank] = useState("KBANK");
  const [issuer, setIssuer] = useState("KBANK");
  const [num, setNum] = useState("");
  const [name, setName] = useState("");
  const hit = num || name ? matchAccount(accounts, { number: num, bank, name, issuer }) : undefined;
  return (
    <section className="mt-6 rounded-2xl border border-border bg-card p-4 sm:p-5">
      <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-semibold"><FlaskConical size={18} className="text-primary" />ทดสอบจับคู่</h2>
      <div className="grid gap-2 sm:grid-cols-[150px_140px_1fr_1fr]">
        <select value={issuer} onChange={(e) => setIssuer(e.target.value)} aria-label="สลิปออกโดยธนาคาร" className="h-10 rounded-lg border border-input bg-background px-2 text-sm">
          {["KBANK", "SCB", "KTB", "BBL", "GSB", "TTB", "BAY"].map((b) => <option key={b} value={b}>สลิปจาก {b}</option>)}
        </select>
        <select value={bank} aria-label="ธนาคารของบัญชี" onChange={(e) => setBank(e.target.value)} className="h-10 rounded-lg border border-input bg-background px-2 text-sm">
          {["KBANK", "SCB", "KTB", "BBL", "GSB", "TTB", "BAY", "PROMPTPAY"].map((b) => <option key={b}>{b}</option>)}
        </select>
        <input value={num} onChange={(e) => setNum(e.target.value)} placeholder="เลขบนสลิป เช่น xxx-x-x3364-x" className="h-10 rounded-lg border border-input bg-background px-3 font-mono text-sm outline-none focus:ring-2 focus:ring-ring" />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="ชื่อบนสลิป (ไม่บังคับ)" className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus:ring-2 focus:ring-ring" />
      </div>
      {hit !== undefined && (
        <p className={`mt-3 rounded-lg px-3 py-2 text-sm ${hit ? "bg-primary/15 text-primary" : "bg-destructive/15 text-destructive"}`}>
          {hit ? `✓ จับคู่ได้: U${hit.row} — ${hit.name}` : "✗ ไม่พบบัญชี หรือมีหลายบัญชีที่ตรงกัน"}
        </p>
      )}
    </section>
  );
}
