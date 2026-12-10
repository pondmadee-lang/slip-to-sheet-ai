import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Download } from "lucide-react";
import { carryForward, clearCarry } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";

export function CarryButton({ tab, onDone }: { tab: string; onDone: () => void }) {
  const run = useServerFn(carryForward);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!confirm(`ดึงยอดสุทธิของวันก่อนหน้ามาใส่ยอดยก (คอลัมน์ W) ของแท็บ ${tab}? ค่าเดิมในยอดยกจะถูกแทนที่`)) return;
    setBusy(true);
    try {
      const r = await run({ data: { tab } });
      toast.success(`ดึงยอดจาก ${r.from} → ${r.to} สำเร็จ ${r.matched} บัญชี${r.missing.length ? ` · ไม่พบยอด ${r.missing.length} บัญชี` : ""}`);
      onDone();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const clear = useServerFn(clearCarry);
  const wipe = async () => {
    if (!confirm(`ลบยอดยก (คอลัมน์ W) ทั้งหมดของแท็บ ${tab}?`)) return;
    setBusy(true);
    try { await clear({ data: { tab } }); toast.success(`ลบยอดยกของ ${tab} แล้ว`); onDone(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <>
      <Button variant="outline" onClick={go} disabled={busy}>
        {busy ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}ดึงยอดยก
      </Button>
      <Button variant="destructive" onClick={wipe} disabled={busy}>ลบยอดยก</Button>
    </>
  );
}
