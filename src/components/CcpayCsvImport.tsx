import { useEffect, useId, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { FileUp, Loader2 } from "lucide-react";
import { getWithdrawalSync, startCcpayCsvImport } from "@/lib/withdrawal.functions";
import { MAX_CCPAY_CSV_BYTES, WITHDRAWAL_UNCERTAIN, withdrawalDay, type WithdrawalJob } from "@/lib/withdrawal";
import { Button } from "./ui/button";

export function CcpayCsvImport({ tab, onDone }: { tab: string; onDone: () => void }) {
  const start = useServerFn(startCcpayCsvImport);
  const read = useServerFn(getWithdrawalSync);
  const helpId = useId();
  const input = useRef<HTMLInputElement>(null);
  const currentTab = useRef(tab);
  currentTab.current = tab;
  const done = useRef(onDone);
  done.current = onDone;
  const active = useRef<AbortController | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const poll = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [message, setMessage] = useState("");
  const [jobId, setJobId] = useState("");

  const clearTimers = () => { clearTimeout(timeout.current); clearTimeout(poll.current); };
  useEffect(() => () => { active.current?.abort(); clearTimers(); }, []);

  const importFile = async (file: File) => {
    if (active.current || locked) return;
    const controller = new AbortController();
    active.current = controller;
    let submitted = false;
    setBusy(true); setJobId(""); setMessage("");
    try {
      const day = withdrawalDay(tab);
      if (!/\.csv$/i.test(file.name) || file.size === 0 || file.size > MAX_CCPAY_CSV_BYTES) {
        setMessage("กรุณาเลือกไฟล์ CSV จากหน้าสรุปปิดรอบ CCPay ขนาดไม่เกิน 128 KB");
        return;
      }
      const csv = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer());
      if (controller.signal.aborted) return;
      if (currentTab.current !== tab) { setMessage("เปลี่ยนแท็บแล้ว กรุณาเลือกไฟล์ใหม่"); return; }
      const header = /^(?:"สรุปวัน"|สรุปวัน),(?:"(\d{4}-\d{2}-\d{2})"|(\d{4}-\d{2}-\d{2}))(?:\r?\n|$)/.exec(csv);
      if (!header || (header[1] ?? header[2]) !== day) {
        setMessage(`วันที่ใน CSV ไม่ตรงกับแท็บ ${tab} (${day}) หรือไม่ใช่ไฟล์สรุปปิดรอบ CCPay`);
        return;
      }
      if (!window.confirm(`นำเข้าไฟล์ ${file.name} ในแท็บ ${tab} (${day})?\nระบบจะลงยอดบอทโอนของ 28 บัญชีในไฟล์ลง AE เท่านั้น ไม่เปลี่ยน AD หรือบัญชีอื่น`)) return;
      submitted = true;
      setMessage(`กำลังนำเข้ายอดถอน CCPay · ${tab}`);
      timeout.current = setTimeout(() => {
        controller.abort(); clearTimers(); setBusy(false); setLocked(true); setMessage(WITHDRAWAL_UNCERTAIN);
      }, 10 * 60 * 1000);
      const started = await start({ data: { tab, csv } });
      if (controller.signal.aborted) return;
      if (started.status === "invalid-csv") {
        setMessage("ไฟล์ไม่ผ่านการตรวจสอบ: ต้องเป็นสรุปปิดรอบ CCPay ของวันที่เลือกและมีบัญชีถอนครบ 28 บัญชี ยังไม่ได้เขียนชีต");
        return;
      }
      let job: WithdrawalJob = started;
      setJobId(job.id);
      while (job.status === "running" && !controller.signal.aborted) {
        await new Promise<void>((resolve) => {
          const finish = () => { clearTimeout(poll.current); controller.signal.removeEventListener("abort", finish); resolve(); };
          controller.signal.addEventListener("abort", finish, { once: true });
          poll.current = setTimeout(finish, 3000);
        });
        if (controller.signal.aborted) return;
        job = await read({ data: { tab, id: started.id } });
        if (job.kind !== "withdraw") throw new Error();
      }
      if (controller.signal.aborted) return;
      if (job.status !== "success" || job.kind !== "withdraw" || "withdrawal" in job.result || job.result.matchedAccounts !== 28) throw new Error();
      const result = job.result;
      const total = result.totalAmount.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      setMessage(`ตรวจยอดใน AE แล้ว · ${tab} · ${result.matchedAccounts} บัญชี · อัปเดต ${result.changedAccounts} บัญชี · ยอดถอนรวม ${total} ฿ · ไม่เปลี่ยน AD หรือบัญชีอื่น`);
      done.current();
    } catch {
      if (!controller.signal.aborted) {
        if (submitted) { setLocked(true); setMessage(WITHDRAWAL_UNCERTAIN); }
        else setMessage("เปิดไฟล์ไม่ได้ หรือวันที่แท็บไม่ถูกต้อง กรุณาตรวจแท็บและเลือกไฟล์ CSV (UTF-8) ใหม่");
      }
    } finally {
      clearTimers();
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  return <div className="max-w-md space-y-1.5">
    <input ref={input} type="file" accept=".csv,text/csv" hidden disabled={busy || locked} onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void importFile(file);
    }} />
    <Button variant="outline" type="button" disabled={busy || locked} aria-describedby={helpId} onClick={() => input.current?.click()}>
      {busy ? <Loader2 size={16} className="motion-safe:animate-spin" /> : <FileUp size={16} />}
      นำเข้ายอดถอน CCPay
    </Button>
    <p id={helpId} className="text-xs text-muted-foreground">เลือกไฟล์ CSV ของแท็บ {tab} · เขียนเฉพาะ AE</p>
    {message && <div role="status" className="rounded-md border border-border bg-card p-2 text-xs">
      <p>{message}</p>
      {jobId && <p className="mt-1 break-all font-mono text-muted-foreground">Job {jobId}</p>}
    </div>}
  </div>;
}