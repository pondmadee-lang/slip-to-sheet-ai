import { useEffect, useId, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, FileUp, Loader2, ShieldAlert, TriangleAlert } from "lucide-react";
import { getWithdrawalSync, startCcpayCsvImport } from "@/lib/withdrawal.functions";
import { MAX_CCPAY_CSV_BYTES, WITHDRAWAL_UNCERTAIN, withdrawalDay, type WithdrawalJob } from "@/lib/withdrawal";
import { Button } from "./ui/button";

type Tone = "info" | "success" | "warn" | "locked";
type Status = { tone: Tone; text: string; jobId?: string | undefined };

const JOB_FAILED = "runner แจ้งว่างานไม่สำเร็จ อาจเขียนบางส่วนแล้ว ตรวจ .logs/latest.json และคอลัมน์ AE ก่อนลองใหม่";
const TIMEOUT_MS = 10 * 60 * 1000;

/** Server messages are fixed strings; show them only when they carry the uncertain-state guidance. */
const uncertainText = (error: unknown) =>
  error instanceof Error && error.message.endsWith(WITHDRAWAL_UNCERTAIN) ? error.message : WITHDRAWAL_UNCERTAIN;

const baht = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function CcpayCsvImport({ tab, onDone }: { tab: string; onDone: () => void }) {
  const start = useServerFn(startCcpayCsvImport);
  const read = useServerFn(getWithdrawalSync);
  const helpId = useId();
  const picker = useRef<HTMLInputElement>(null);
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const doneRef = useRef(onDone);
  doneRef.current = onDone;
  const run = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);
  const locked = status?.tone === "locked";

  useEffect(() => () => run.current?.abort(), []);

  const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => { clearTimeout(timer); resolve(); }, { once: true });
  });

  const importFile = async (file: File) => {
    if (run.current || locked) return;
    const controller = new AbortController();
    run.current = controller;
    let submitted = false;
    let jobId: string | undefined;
    setBusy(true); setStatus(null);
    const deadline = setTimeout(() => {
      controller.abort();
      setBusy(false);
      setStatus({ tone: "locked", text: `รอผลเกิน 10 นาที — ${WITHDRAWAL_UNCERTAIN}`, jobId });
    }, TIMEOUT_MS);
    try {
      let day: string;
      try { day = withdrawalDay(tab); }
      catch { setStatus({ tone: "warn", text: "วันที่แท็บไม่ถูกต้อง หรือเป็นวันอนาคต" }); return; }
      if (!/\.csv$/i.test(file.name) || file.size === 0 || file.size > MAX_CCPAY_CSV_BYTES) {
        setStatus({ tone: "warn", text: "กรุณาเลือกไฟล์ CSV จากหน้าสรุปปิดรอบ CCPay ขนาดไม่เกิน 128 KB" });
        return;
      }
      let csv: string;
      try { csv = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()); }
      catch { setStatus({ tone: "warn", text: "เปิดไฟล์ไม่ได้ กรุณาเลือกไฟล์ CSV (UTF-8) ใหม่" }); return; }
      if (controller.signal.aborted) return;
      if (tabRef.current !== tab) { setStatus({ tone: "warn", text: "เปลี่ยนแท็บแล้ว กรุณาเลือกไฟล์ใหม่" }); return; }
      const header = /^(?:"สรุปวัน"|สรุปวัน),(?:"(\d{4}-\d{2}-\d{2})"|(\d{4}-\d{2}-\d{2}))(?:\r?\n|$)/.exec(csv);
      if (!header || (header[1] ?? header[2]) !== day) {
        setStatus({ tone: "warn", text: `วันที่ใน CSV ไม่ตรงกับแท็บ ${tab} (${day}) หรือไม่ใช่ไฟล์สรุปปิดรอบ CCPay` });
        return;
      }
      if (!window.confirm(`นำเข้าไฟล์ ${file.name} ในแท็บ ${tab} (${day})?\nระบบจะลงยอดบอทโอนของ 28 บัญชีในไฟล์ลง AE เท่านั้น ไม่เปลี่ยน AD หรือบัญชีอื่น`)) return;

      submitted = true;
      setStatus({ tone: "info", text: `กำลังส่งไฟล์ไปที่ runner · ${tab}` });
      const started = await start({ data: { tab, csv } });
      if (controller.signal.aborted) return;
      if (started.status === "invalid-csv") {
        setStatus({ tone: "warn", text: "ไฟล์ไม่ผ่านการตรวจสอบ: ต้องเป็นสรุปปิดรอบ CCPay ของวันที่เลือกและมีบัญชีถอนครบ 28 บัญชี · ยังไม่ได้เขียนชีต" });
        return;
      }
      if (started.status === "not-started") {
        setStatus({ tone: "warn", text: started.reason });
        return;
      }

      let job: WithdrawalJob = started;
      jobId = job.id;
      setStatus({ tone: "info", text: `runner กำลังลงยอดใน AE · ${tab}`, jobId });
      while (job.status === "running") {
        await wait(3000, controller.signal);
        if (controller.signal.aborted) return;
        job = await read({ data: { tab, id: jobId } });
        if (controller.signal.aborted) return;
      }
      if (job.status === "error") { setStatus({ tone: "locked", text: JOB_FAILED, jobId }); return; }
      if (job.status !== "success" || job.kind !== "withdraw" || "withdrawal" in job.result || job.result.matchedAccounts !== 28) {
        setStatus({ tone: "locked", text: WITHDRAWAL_UNCERTAIN, jobId });
        return;
      }
      const r = job.result;
      setStatus({
        tone: "success", jobId,
        text: `ลงยอดใน AE แล้ว · ${tab} · ${r.matchedAccounts} บัญชี · อัปเดต ${r.changedAccounts} บัญชี · ยอดถอนรวม ${baht(r.totalAmount)} ฿ · ไม่เปลี่ยน AD หรือบัญชีอื่น`,
      });
      doneRef.current();
    } catch (error) {
      if (controller.signal.aborted) return;
      setStatus(submitted
        ? { tone: "locked", text: uncertainText(error), jobId }
        : { tone: "warn", text: "เปิดไฟล์ไม่ได้ หรือวันที่แท็บไม่ถูกต้อง กรุณาเลือกไฟล์ใหม่" });
    } finally {
      clearTimeout(deadline);
      run.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  };

  const unlock = () => {
    if (window.confirm("ตรวจคอลัมน์ AE ในชีต และ .logs/latest.json ในเครื่อง runner แล้วใช่ไหม?\nถ้างานเดิมเขียนครบแล้ว ไม่ต้องนำเข้าซ้ำ")) setStatus(null);
  };

  const Icon = status?.tone === "success" ? CheckCircle2 : status?.tone === "locked" ? ShieldAlert : status?.tone === "warn" ? TriangleAlert : null;
  const box = {
    info: "border-border bg-card",
    success: "border-success/40 bg-success/10",
    warn: "border-amber-400/40 bg-amber-400/10",
    locked: "border-destructive/50 bg-destructive-surface/30",
  } satisfies Record<Tone, string>;

  return <div className="max-w-md space-y-1.5">
    <input ref={picker} type="file" accept=".csv,text/csv" hidden disabled={busy || locked} onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void importFile(file);
    }} />
    <Button variant="outline" type="button" disabled={busy || locked} aria-describedby={helpId} onClick={() => picker.current?.click()}>
      {busy ? <Loader2 size={16} className="motion-safe:animate-spin" /> : <FileUp size={16} />}
      นำเข้ายอดถอน CCPay
    </Button>
    <p id={helpId} className="text-xs text-muted-foreground">เลือกไฟล์ CSV ของแท็บ {tab} · เขียนเฉพาะ AE</p>
    {status && <div role="status" className={`rounded-md border p-2 text-xs ${box[status.tone]}`}>
      <p className="flex gap-1.5">{Icon && <Icon size={14} className="mt-0.5 shrink-0" aria-hidden />}<span>{status.text}</span></p>
      {status.jobId && <p className="mt-1 break-all font-mono text-muted-foreground">Job {status.jobId}</p>}
      {locked && <Button variant="ghost" size="sm" type="button" className="mt-1 h-7 px-2 text-xs" onClick={unlock}>ตรวจแล้ว ปลดล็อกปุ่ม</Button>}
    </div>}
  </div>;
}
