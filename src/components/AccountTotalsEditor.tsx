import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { updateAccountTotals } from "@/lib/admin.functions";
import { amtOf } from "@/lib/ledger";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

export function AccountTotalsEditor({ tab, row, name, deposit, withdraw }: {
  tab: string; row: number; name: string; deposit: string; withdraw: string;
}) {
  const [snapshot, setSnapshot] = useState<{ deposit: string; withdraw: string } | null>(null);
  const [dep, setDep] = useState("");
  const [wd, setWd] = useState("");
  const [busy, setBusy] = useState(false);
  const save = useServerFn(updateAccountTotals);
  const qc = useQueryClient();
  const open = () => {
    if ((deposit.trim() && amtOf(deposit) === null) || (withdraw.trim() && amtOf(withdraw) === null)) {
      toast.error("ยอดเดิมอ่านไม่ได้ กรุณาตรวจข้อมูลในชีตก่อน"); return;
    }
    setDep(String(amtOf(deposit) ?? 0)); setWd(String(Math.abs(amtOf(withdraw) ?? 0)));
    setSnapshot({ deposit, withdraw });
  };
  return <>
    <Button variant="outline" size="sm" className="ml-2" onClick={open} aria-label={`แก้ไขฝาก–ถอน ${name}`}><Pencil size={12} />แก้ไขฝาก–ถอน</Button>
    <Dialog open={snapshot !== null} onOpenChange={(v) => { if (!v && !busy) setSnapshot(null); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>แก้ไขยอดฝาก–ถอน</DialogTitle><DialogDescription>{tab} · {name}</DialogDescription></DialogHeader>
        <form className="space-y-4" onSubmit={async (e) => {
          e.preventDefault(); if (!snapshot || busy) return;
          setBusy(true);
          try {
            await save({ data: { tab, row, name, expectDeposit: snapshot.deposit, expectWithdraw: snapshot.withdraw, deposit: Number(dep), withdraw: Number(wd) } });
            await Promise.all(["daySummary", "dashboard", "monthly", "daily-closing"].map((key) => qc.invalidateQueries({ queryKey: [key] })));
            toast.success("แก้ไขยอดฝาก–ถอนแล้ว", { description: `${tab} · ${name}` }); setSnapshot(null);
          } catch (err) { toast.error(err instanceof Error ? err.message : "บันทึกไม่สำเร็จ"); }
          finally { setBusy(false); }
        }}>
          <p className="text-sm text-muted-foreground">ระบุยอดรวมใหม่ของวันนั้น ยอดถอนกรอกเป็นจำนวนบวก</p>
          {[["ยอดฝาก (บาท)", dep, setDep], ["ยอดถอน (บาท)", wd, setWd]].map(([label, value, setter]) => <label key={String(label)} className="block text-sm">{String(label)}<input required type="number" min="0" max="1000000000" step="0.01" disabled={busy} value={String(value)} onChange={(e) => (setter as (v: string) => void)(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-input bg-background px-3 font-mono" /></label>)}
          <div className="flex justify-end gap-2"><Button type="button" variant="outline" disabled={busy} onClick={() => setSnapshot(null)}>ยกเลิก</Button><Button type="submit" disabled={busy}>{busy ? "กำลังบันทึก…" : "บันทึก"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  </>;
}
