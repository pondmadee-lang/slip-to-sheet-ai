import { Suspense, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/PageHeader";
import { SearchX } from "lucide-react";
import { bankClass } from "@/lib/bankStyle";
import { amtTone, fmtBaht, type MasterAccount } from "@/lib/ledger";
import { accountLimitUsage, compareAccountLimitUsage } from "@/lib/account-limits";

export function MasterAccounts({ accounts }: { accounts: MasterAccount[] }) {
  const banks = useMemo(() => [...new Set(accounts.map((a) => a.bank))], [accounts]);
  const [bank, setBank] = useState("ทั้งหมด");
  const [active, setActive] = useState(false);
  const list = accounts.filter((a) => (bank === "ทั้งหมด" || a.bank === bank) && (!active || a.net || a.received || a.moved || a.withdrawn)).sort(compareAccountLimitUsage);
  return (
    <section className="mt-6">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-2 font-display text-lg font-semibold">บัญชีตามการใช้วงเงิน</h2>
        {["ทั้งหมด", ...banks].map((b) => (
          <Button variant="ghost" key={b} onClick={() => setBank(b)} className={`rounded-full border px-3 py-1 text-xs font-medium transition ${b === "ทั้งหมด" ? (bank === b ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card") : `${bankClass(b)} ${bank === b ? "bank-chip-on" : "bank-chip"}`}`}>{b}</Button>
        ))}
        <label className="ml-auto flex items-center gap-2 text-xs text-muted-foreground"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />เฉพาะที่มีความเคลื่อนไหว</label>
      </div>
      <Suspense>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {list.map((a) => {
            const usage = accountLimitUsage(a);
            return (
            <div key={a.row} className={`bank-card ${bankClass(a.bank)} rounded-xl border border-border bg-card p-3 shadow-sm transition hover:-translate-y-0.5`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{a.name.replace(/\s\S+\s\d+$/, "")}</p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-xs text-muted-foreground"><span className={`${bankClass(a.bank)} bank-chip rounded px-1.5 py-px font-sans text-[calc((10px+5pt+var(--font-shift,0pt))*var(--font-scale,1))] font-semibold`}>{a.bank}</span>{a.number}</p>
                </div>
                <span className="shrink-0 rounded bg-secondary px-1.5 py-0.5 font-mono text-[calc((10px+5pt+var(--font-shift,0pt))*var(--font-scale,1))]">U{a.row}{a.code ? ` · ${a.code}` : ""}</span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-[calc((11px+5pt+var(--font-shift,0pt))*var(--font-scale,1))] text-muted-foreground">วงเงินต่อวัน</span>
                <span className="font-mono text-lg text-primary-soft">{usage.limit === null ? "ยังไม่กำหนด" : fmtBaht(usage.limit)}</span>
              </div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="text-[calc((11px+5pt+var(--font-shift,0pt))*var(--font-scale,1))] text-muted-foreground">วันนี้ใช้ไป</span>
                <span className={`font-mono text-lg ${usage.excess > 0 ? "text-destructive-foreground" : "text-primary-soft"}`}>{fmtBaht(usage.used)}</span>
              </div>
              {usage.limit !== null && <div className="mt-2">
                <p className="mb-1 text-xs text-primary-soft">ใช้แล้ว {((usage.used / usage.limit) * 100).toFixed(1)}%</p>
                <div className="mb-1 flex flex-wrap justify-between gap-1 text-xs text-muted-foreground"><span>เหลือ {fmtBaht(usage.remaining!)}</span>{usage.excess > 0 ? <span className="text-destructive-foreground">เกินวงเงิน {fmtBaht(usage.excess)}</span> : usage.remaining === 0 ? <span className="text-primary-soft">เต็มวงเงิน</span> : null}</div>
                <div role="progressbar" aria-label={`ใช้วงเงิน ${a.name}`} aria-valuemin={0} aria-valuemax={usage.limit} aria-valuenow={Math.min(usage.used, usage.limit)} className="h-3 overflow-hidden rounded-full bg-secondary"><div className={`h-full rounded-full ${usage.percent > 90 ? "bg-red-500" : usage.percent > 60 ? "bg-yellow-400" : "bg-green-500"}`} style={{ width: `${usage.percent}%` }} /></div>
              </div>}
              <div className="mt-1 flex flex-wrap gap-3 text-[calc((11px+5pt+var(--font-shift,0pt))*var(--font-scale,1))] text-muted-foreground">
                <span className={amtTone(a.received)}>รับ {fmtBaht(a.received)}</span><span className={amtTone(a.moved)}>ย้าย {fmtBaht(a.moved)}</span><span className={amtTone(a.withdrawn)}>กด {fmtBaht(a.withdrawn)}</span>
              </div>
              {a.status && <p className="mt-1 break-words text-[calc((11px+5pt+var(--font-shift,0pt))*var(--font-scale,1))] text-primary-soft">{a.status}</p>}
            </div>
          ); })}
        </div>
        {list.length === 0 && <EmptyState icon={<SearchX size={22} />}>ไม่พบบัญชีตามตัวกรอง</EmptyState>}
      </Suspense>
    </section>
  );
}

