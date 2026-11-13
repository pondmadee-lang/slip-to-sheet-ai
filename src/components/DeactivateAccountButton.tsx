import { useRef, useState } from "react";
import { Loader2, Power } from "lucide-react";
import { fmtBaht } from "@/lib/ledger";
import { AlertDialog, AlertDialogTrigger, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel, AlertDialogAction } from "@/components/ui/alert-dialog";

export function DeactivateAccountButton({ name, net, disabled = false, onConfirm }: {
  name: string; net: number; disabled?: boolean; onConfirm: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef(false);
  const submit = async () => {
    if (pending.current) return;
    pending.current = true; setBusy(true); setError("");
    try { await onConfirm(); setOpen(false); }
    catch (err) { setError(err instanceof Error ? err.message : "ปิดใช้งานไม่สำเร็จ กรุณารีเฟรชตรวจสอบ"); }
    finally { pending.current = false; setBusy(false); }
  };
  return <AlertDialog open={open} onOpenChange={(next) => { if (!pending.current) { setOpen(next); setError(""); } }}>
    <AlertDialogTrigger asChild><button disabled={disabled} title={disabled ? "สร้างแท็บวันนี้ก่อนปิดใช้งาน" : undefined} className="mx-1 inline-flex items-center gap-1 rounded-lg border border-input px-2 py-1.5 text-xs hover:bg-accent disabled:opacity-50"><Power size={14} />ปิดใช้งาน</button></AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>ปิดใช้งานบัญชีนี้?</AlertDialogTitle>
        <AlertDialogDescription asChild><div className="space-y-2 text-left">
          <p className="break-words font-medium text-foreground">{name}</p>
          <p>ย้ายไป “บัญชีปิดใช้งาน” ตั้งแต่วันนี้ และเก็บยอดสุทธิ <strong className="font-mono text-foreground">{fmtBaht(net)} ฿</strong> รวมไว้ครั้งเดียว</p>
          <p>ชื่อบัญชีจะถูกเอาออกจากตารางของวันนี้และต้นฉบับ วันถัดไปจึงไม่นำบัญชีนี้มาด้วย รายการที่บันทึกไว้แล้วยังอยู่ และนำกลับมาใช้งานได้ภายหลัง หากยอดเปลี่ยน ระบบจะให้รีเฟรชก่อนยืนยันใหม่</p>
          <p>เป็นการปิดใช้งานในตารางเทพเท่านั้น ไม่ใช่การปิดบัญชีกับธนาคาร</p>
        </div></AlertDialogDescription>
      </AlertDialogHeader>
      {error && <p role="alert" className="text-sm text-destructive-foreground">{error}</p>}
      <AlertDialogFooter>
        <AlertDialogCancel disabled={busy}>ยกเลิก</AlertDialogCancel>
        <AlertDialogAction disabled={busy} onClick={(e) => { e.preventDefault(); void submit(); }}>{busy && <Loader2 className="mr-2 animate-spin" size={14} />}{busy ? "กำลังบันทึก…" : "ยืนยันปิดใช้งาน"}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}
