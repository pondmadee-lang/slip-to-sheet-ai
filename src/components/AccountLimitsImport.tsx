import { useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { importAccountLimits } from "@/lib/admin.functions";
import { accountLimitKey, parseAccountLimits } from "@/lib/account-limits";
import type { MasterAccount } from "@/lib/ledger";

export function AccountLimitsImport({
  accounts,
  onDone,
}: {
  accounts: MasterAccount[];
  onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const save = useServerFn(importAccountLimits);
  const preview = useMemo(() => {
    if (!text.trim()) return null;
    try {
      const parsed = parseAccountLimits(text);
      const keys = new Set(
        accounts.filter((a) => a.number).map((a) => accountLimitKey(a.bank, a.number)),
      );
      const unmatched = parsed.entries.filter((e) => !keys.has(accountLimitKey(e.bank, e.number)));
      return { ...parsed, unmatched, error: "" };
    } catch (e) {
      return {
        entries: [],
        missing: [],
        unmatched: [],
        error: e instanceof Error ? e.message : "ข้อมูลไม่ถูกต้อง",
      };
    }
  }, [text, accounts]);
  const submit = async () => {
    if (!preview?.entries.length || preview.error || preview.unmatched.length) return;
    setBusy(true);
    try {
      // Submit only the account identity and limit; never transmit unrelated login fields.
      const result = await save({ data: { entries: preview.entries } });
      toast.success(`บันทึกวงเงิน ${result.imported} บัญชีแล้ว`);
      setText("");
      setOpen(false);
      onDone();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex h-10 items-center gap-1 rounded-xl border border-border bg-card px-4 text-sm font-medium"
      >
        <Upload size={16} />
        นำเข้าวงเงิน
      </button>
      {open && (
        <section
          className="basis-full rounded-2xl border border-border bg-card p-4"
          aria-label="นำเข้าวงเงินบัญชี"
        >
          <div className="mb-2 flex items-center justify-between">
            <h2 className="font-display font-semibold">นำเข้าวงเงินบัญชี</h2>
            <button onClick={() => setOpen(false)} aria-label="ปิดนำเข้าวงเงิน">
              <X size={16} />
            </button>
          </div>
          <p className="mb-3 text-sm text-muted-foreground">
            ใช้เลขท้ายชื่อในวงเล็บ · 1 = 10,000 บาท · 10 = 100,000 บาท · 200 = 2,000,000 บาท
          </p>
          <input
            ref={input}
            type="file"
            accept=".json,.txt,application/json,text/plain"
            className="hidden"
            aria-label="ไฟล์ข้อมูลวงเงิน"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file) {
                if (file.size > 2_000_000) toast.error("ไฟล์ต้องไม่เกิน 2 MB");
                else setText(await file.text());
              }
              e.target.value = "";
            }}
          />
          <button
            onClick={() => input.current?.click()}
            className="mb-2 rounded-lg border border-input px-3 py-2 text-sm"
          >
            เลือกไฟล์ JSON / TXT
          </button>
          <textarea
            aria-label="ข้อมูลวงเงิน JSON"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="วาง JSON ที่มี data, bankname, bankaccount และ realname"
            className="min-h-28 w-full rounded-lg border border-input bg-background p-3 font-mono text-xs"
          />
          {preview && (
            <div className="mt-2 space-y-1 text-sm" aria-live="polite">
              {preview.error ? (
                <p className="text-destructive-foreground">{preview.error}</p>
              ) : (
                <>
                  <p>
                    พร้อมบันทึก {preview.entries.length} บัญชี · ไม่ระบุวงเล็บ{" "}
                    {preview.missing.length} บัญชี
                  </p>
                  {preview.missing.length > 0 && (
                    <p className="text-muted-foreground">
                      ไม่เปลี่ยนวงเงินเดิม:{" "}
                      {preview.missing
                        .map((e) => `${e.displayName} ${e.bank} …${e.number.slice(-4)}`)
                        .join(" · ")}
                    </p>
                  )}
                  {preview.unmatched.length > 0 && (
                    <p className="text-destructive-foreground">
                      ไม่พบบัญชี:{" "}
                      {preview.unmatched
                        .map((e) => `${e.displayName} ${e.bank} …${e.number.slice(-4)}`)
                        .join(" · ")}
                    </p>
                  )}
                </>
              )}
            </div>
          )}
          <button
            disabled={
              busy || !preview?.entries.length || !!preview.error || !!preview.unmatched.length
            }
            onClick={submit}
            className="mt-3 flex h-10 items-center gap-2 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground disabled:bg-secondary disabled:text-muted-foreground"
          >
            {busy && <Loader2 size={16} className="animate-spin" />}บันทึกวงเงิน
          </button>
        </section>
      )}
    </>
  );
}
