import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "./ui/button";
import { getWithdrawalSync, startWithdrawalSync } from "@/lib/withdrawal.functions";
import { withdrawalDay, WITHDRAWAL_UNCERTAIN, type WithdrawalJob, type WithdrawalResult } from "@/lib/withdrawal";

function WithdrawalCounts({ result }: { result: WithdrawalResult }) {
  return <p>ถอน: ตรงกัน {result.matchedAccounts} บัญชี · เปลี่ยนแปลง {result.changedAccounts} บัญชี · รวม {result.totalAmount.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ฿ · บัญชีอื่นคงยอดเดิม {result.otherSheetAccountsNotInCcpay} บัญชี</p>;
}

function withdrawalCounts(job: WithdrawalJob): WithdrawalResult | null {
  if (job.status === "partial") return job.result.withdrawal;
  if (job.status === "success") return "withdrawal" in job.result ? job.result.withdrawal : job.result;
  return null;
}

export function DepositWithdrawalSyncButton({ tab, onDone }: { tab: string; onDone: () => void }) {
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
    if (!window.confirm(`ซิงค์ฝาก-ถอนของแท็บ ${tab} (${day})?\nขอบเขตการซิงค์คือเขียนทับยอดถอนคอลัมน์ AE และยอดฝากคอลัมน์ AD ของบัญชีที่ตรงกัน บัญชีอื่นคงยอดเดิม\nขณะนี้ยังไม่ได้ตั้งค่าเว็บหลังบ้านสำหรับรายการเติมเงิน จึงยังไม่ดึงและไม่เขียนยอดฝากใน AD ระบบจะซิงค์เฉพาะ AE ก่อน\nกรุณาตรวจวันที่ก่อนยืนยัน`)) return;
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
          if (next.status === "success" || next.status === "partial") {
            active.current = false;
            if (next.status === "partial") {
              setMessage(`ซิงค์ยอดถอนสำเร็จ แต่ยอดฝากยังไม่ได้ซิงค์ · ${tab} (${day})`);
            } else {
              setMessage(next.kind === "both" ? `ซิงค์ฝาก-ถอนสำเร็จ · ${tab} (${day})` : `ซิงค์ยอดถอนสำเร็จ · ${tab} (${day})`);
            }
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
        {busy ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}ซิงค์ฝาก-ถอน
      </Button>
      {busy && <Button variant="outline" size="sm" onClick={stop}>หยุดติดตาม</Button>}
    </div>
    {message && <div role="status" aria-live="polite" className={`rounded-lg border p-3 text-sm ${job?.status === "partial" ? "border-destructive/50 bg-destructive-surface/30" : "border-border bg-card"}`}>
      <p>{message}</p>
      {job && <p className="break-all font-mono text-xs text-muted-foreground">{jobTab} · Job {job.id}</p>}
      {job && (() => { const result = withdrawalCounts(job); return result ? <WithdrawalCounts result={result} /> : null; })()}
      {job?.status === "partial" && <>
        <p className="mt-1 font-medium text-destructive-foreground">ยอดฝากไม่ได้ซิงค์: {job.result.deposit.message}</p>
        <p className="mt-2 border-t border-destructive/40 pt-2 text-xs">ปลดล็อกปุ่มแล้วเพราะงานถอนเสร็จและไม่มีความไม่แน่นอน แต่อย่ากดซ้ำโดยไม่ตรวจ AE, AD และ runner ก่อน เพราะจะเริ่มเขียนยอดถอนอีกครั้ง ส่วน AD ยังไม่ถูกเขียนจนกว่าจะตั้งค่าเว็บหลังบ้าน</p>
      </>}
      {job?.status === "success" && job.kind === "both" && <p>ฝาก: ซิงค์สำเร็จ</p>}
    </div>}
  </div>;
}