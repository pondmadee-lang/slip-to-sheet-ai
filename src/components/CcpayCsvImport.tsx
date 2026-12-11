import { useId, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, FileUp, Loader2, TriangleAlert } from "lucide-react";
import { startCcpayCsvImport } from "@/lib/withdrawal.functions";
import { MAX_CCPAY_CSV_BYTES, withdrawalDay } from "@/lib/withdrawal";
import { Button } from "./ui/button";

type Status = { tone: "info" | "success" | "warn"; text: string };

const baht = (n: number) => n.toLocaleString("th-TH", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const TONE = {
  info: "border-border bg-card",
  success: "border-success/40 bg-success/10",
  warn: "border-amber-400/40 bg-amber-400/10",
} as const;

/** Import CCPay's daily-close CSV straight into the tab's AE column (fixed values; safe to repeat). */
export function CcpayCsvImport({ tab, onDone }: { tab: string; onDone: () => void }) {
  const start = useServerFn(startCcpayCsvImport);
  const helpId = useId();
  const picker = useRef<HTMLInputElement>(null);
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<Status | null>(null);

  const importFile = async (file: File) => {
    if (busy) return;
    setBusy(true); setStatus(null);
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
      if (tabRef.current !== tab) { setStatus({ tone: "warn", text: "เปลี่ยนแท็บแล้ว กรุณาเลือกไฟล์ใหม่" }); return; }
      const header = /^\uFEFF?(?:"สรุปวัน"|สรุปวัน),(?:"(\d{4}-\d{2}-\d{2})"|(\d{4}-\d{2}-\d{2}))(?:\r?\n|$)/.exec(csv);
      if (!header || (header[1] ?? header[2]) !== day) {
        setStatus({ tone: "warn", text: `วันที่ใน CSV ไม่ตรงกับแท็บ ${tab} (${day}) หรือไม่ใช่ไฟล์สรุปปิดรอบ CCPay` });
        return;
      }
      if (!window.confirm(`นำเข้าไฟล์ ${file.name} ในแท็บ ${tab} (${day})?\nระบบจะลงยอดบอทโอนของ 28 บัญชีในไฟล์ลง AE เท่านั้น ไม่เปลี่ยน AD หรือบัญชีอื่น`)) return;

      setStatus({ tone: "info", text: `กำลังลงยอดถอนใน AE · ${tab}` });
      const r = await start({ data: { tab, csv } });
      if (r.status === "rejected") { setStatus({ tone: "warn", text: r.reason }); return; }
      setStatus({
        tone: "success",
        text: `ลงยอดใน AE แล้ว · ${r.tab} · ${r.matchedAccounts} บัญชี · อัปเดต ${r.changedAccounts} บัญชี · ยอดถอนรวม ${baht(r.totalAmount)} ฿ · ไม่เปลี่ยน AD หรือบัญชีอื่น`,
      });
      onDone();
    } catch (error) {
      const detail = error instanceof Error && /ตรวจค่า AE/.test(error.message) ? error.message : "เชื่อมต่อชีตไม่สำเร็จ";
      setStatus({ tone: "warn", text: `${detail} — ตรวจคอลัมน์ AE แล้วนำเข้าใหม่ได้ ระบบเขียนยอดคงที่ จึงไม่บวกซ้ำ` });
    } finally {
      setBusy(false);
    }
  };

  const Icon = status?.tone === "success" ? CheckCircle2 : status?.tone === "warn" ? TriangleAlert : null;
  return <div className="max-w-md space-y-1.5">
    <input ref={picker} type="file" accept=".csv,text/csv" hidden disabled={busy} onChange={(event) => {
      const file = event.currentTarget.files?.[0];
      event.currentTarget.value = "";
      if (file) void importFile(file);
    }} />
    <Button variant="outline" type="button" disabled={busy} aria-describedby={helpId} onClick={() => picker.current?.click()}>
      {busy ? <Loader2 size={16} className="motion-safe:animate-spin" /> : <FileUp size={16} />}
      นำเข้ายอดถอน CCPay
    </Button>
    <p id={helpId} className="text-xs text-muted-foreground">เลือกไฟล์ CSV ของแท็บ {tab} · เขียนเฉพาะ AE</p>
    {status && <div role="status" className={`rounded-md border p-2 text-xs ${TONE[status.tone]}`}>
      <p className="flex gap-1.5">{Icon && <Icon size={14} className="mt-0.5 shrink-0" aria-hidden />}<span>{status.text}</span></p>
    </div>}
  </div>;
}
