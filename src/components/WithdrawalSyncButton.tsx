import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "./ui/button";
import { getWithdrawalSync, startWithdrawalSync } from "@/lib/withdrawal.functions";
import { withdrawalDay, WITHDRAWAL_UNCERTAIN, type WithdrawalJob } from "@/lib/withdrawal";

export function WithdrawalSyncButton({ tab, onDone }: { tab: string; onDone: () => void }) {
  const start = useServerFn(startWithdrawalSync);
  const read = useServerFn(getWithdrawalSync);
  const active = useRef(false);
  const generation = useRef(0);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const done = useRef(onDone);
  done.current = onDone;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [job, setJob] = useState<WithdrawalJob | null>(null);
  const [jobTab, setJobTab] = useState("");
  const clearTimers = () => { timers.current.forEach(clearTimeout); timers.current = []; };
  useEffect(() => () => { generation.current++; clearTimers(); }, []);

  const stop = () => {
    generation.current++;
    clearTimers();
    setBusy(false);
    // Keep the start guard locked after ambiguous completion; cancellation is local only.
    setMessage(`หยุดติดตามแล้ว (ไม่ได้ยกเลิกงานที่ runner) — ${WITHDRAWAL_UNCERTAIN}`);
  };

  const run = async () => {
    if (active.current) return;
    let day: string;
    try { day = withdrawalDay(tab); }
    catch { setMessage("วันที่ไม่ถูกต้อง หรือเป็นวันอนาคต (กรุงเทพฯ)"); return; }
    if (!window.confirm(`ซิงก์ยอดถอนของแท็บ ${tab} (${day})?\nระบบจะเขียนทับยอดถอนคอลัมน์ AE ของบัญชีที่ตรงกัน บัญชีอื่นคงยอดเดิม กรุณาตรวจวันที่ก่อนยืนยัน`)) return;
    active.current = true;
    const token = ++generation.current;
    const current = () => generation.current === token;
    setBusy(true); setJob(null); setJobTab(tab); setMessage(`กำลังซิงก์ ${tab} (${day})`);
    timers.current.push(setTimeout(() => {
      if (!current()) return;
      generation.current++; clearTimers(); setBusy(false); setMessage(WITHDRAWAL_UNCERTAIN);
    }, 10 * 60 * 1000));
    try {
      let next: WithdrawalJob = await start({ data: { tab } });
      while (current()) {
        setJob(next);
        if (next.status !== "running") {
          clearTimers(); setBusy(false);
          if (next.status === "success") {
            active.current = false;
            setMessage(`ซิงก์สำเร็จ · ${tab} (${day})`);
            done.current();
          } else {
            setMessage(`runner แจ้งว่างานไม่สำเร็จ กรุณาตรวจชีตก่อนเริ่มใหม่ — ${WITHDRAWAL_UNCERTAIN}`);
          }
          return;
        }
        await new Promise<void>((resolve) => { timers.current.push(setTimeout(resolve, 3000)); });
        if (!current()) return;
        next = await read({ data: { tab, id: next.id } });
      }
    } catch {
      if (current()) { clearTimers(); setBusy(false); setMessage(WITHDRAWAL_UNCERTAIN); }
    }
  };

  return <div className="max-w-xl space-y-2">
    <div className="flex items-center gap-2">
      <Button variant="outline" disabled={busy || active.current} onClick={run} className="h-9 gap-1 rounded-lg border border-border bg-card px-3 text-sm hover:bg-accent disabled:bg-secondary disabled:text-muted-foreground">
        {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}ซิงค์รายการถอน
      </Button>
      {busy && <Button variant="outline" size="sm" onClick={stop}>หยุดติดตาม</Button>}
    </div>
    {message && <div role="status" aria-live="polite" className="rounded-lg border border-border bg-card p-3 text-sm">
      <p>{message}</p>
      {job && <p className="break-all font-mono text-xs text-muted-foreground">{jobTab} · Job {job.id}</p>}
      {job?.status === "success" && <p>ตรงกัน {job.result.matchedAccounts} บัญชี · เปลี่ยนแปลง {job.result.changedAccounts} บัญชี · รวม {job.result.totalAmount.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ฿ · บัญชีอื่นคงยอดเดิม {job.result.otherSheetAccountsNotInCcpay} บัญชี</p>}
    </div>}
  </div>;
}