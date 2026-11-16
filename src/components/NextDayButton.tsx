import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { addNextDay } from "@/lib/admin.functions";
import { Button } from "@/components/ui/button";

/** Adds the next daily page without waiting for the previous day to be closed. */
export function NextDayButton({ onOpen }: { onOpen: (tab: string) => void }) {
  const run = useServerFn(addNextDay);
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!confirm("สร้างหน้าถัดไปจากแท็บ ต้นฉบับ? ทำได้แม้วันก่อนยังไม่ปิดยอด ยอดยก (คอลัมน์ W) จะเว้นว่างไว้ กดดึงยอดยกทีหลังได้")) return;
    setBusy(true);
    try {
      const r = await run();
      onOpen(r.name);
      r.created ? toast.success(`สร้างแท็บ ${r.name} แล้ว · ยอดยกยังว่าง`) : toast.info(`เปิดแท็บ ${r.name} ที่มีอยู่แล้ว`);
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      qc.invalidateQueries({ queryKey: ["daySummary"] });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <Button variant="outline" onClick={go} disabled={busy} className="ml-1 flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-xs hover:bg-accent disabled:bg-secondary disabled:text-muted-foreground">
      {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}เพิ่มหน้า
    </Button>
  );
}
