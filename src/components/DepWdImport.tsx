// ดึงยอดรายการฝาก - ถอน: bookmarklet from the back-office site → paste → write AD/AE of a daily tab.
// Lives on the home page; accounts/tabs are passed in so opening it costs no extra Sheets reads.
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Bookmark, CheckCircle2, Circle, Download, Loader2, Save, XCircle } from "lucide-react";
import { writeDepWd } from "@/lib/admin.functions";
import { fmtBaht, type MasterAccount } from "@/lib/ledger";
import { aggregate, BOOKMARKLETS, IMPORT_GROUPS, guessKind, type BoImportGroup, type BoPayload } from "@/lib/backoffice";
import { Button } from "@/components/ui/button";

type Status = "idle" | "saving" | "done" | "error" | "skip";
type Parsed = ReturnType<typeof parseBox>;

function parseBox(text: string, accounts: MasterAccount[], kind: BoImportGroup, tab: string) {
  if (!text.trim()) return null;
  try {
    const p = JSON.parse(text) as BoPayload;
    if (!Array.isArray(p.rows) || !Array.isArray(p.headers)) throw new Error();
    if (p.importGroup && p.importGroup !== kind) throw new Error("เลือกช่องให้ตรงกับบุ๊กมาร์กที่ใช้");
    if (!p.importGroup && kind !== "withdraw") throw new Error("เปลี่ยนบุ๊กมาร์กเป็นแบบแยกกลุ่มใหม่ก่อนบันทึก");
    return { p, ...aggregate(p, accounts, undefined, kind === "floating" ? "deposit" : kind, tab) };
  } catch (e) {
    if (e instanceof Error && /บุ๊กมาร์ก|เวลาเติม|เลือกช่อง/.test(e.message)) return { error: e.message } as const;
    return { error: "ข้อความไม่ถูกต้อง — กดบุ๊กมาร์กบนเว็บหลังบ้านใหม่แล้ววางอีกครั้ง" } as const;
  }
}

const ok = (x: Parsed) => !!x && "totals" in x && x.cols.accCol >= 0 && x.cols.amtCol >= 0;
const LABEL: Record<BoImportGroup, string> = { deposit: "ฝากปกติ (AD)", withdraw: "ถอน + ตัดเครดิต (AE)", floating: "ฝากลอย SOS" };

export function DepWdImport({ accounts, tabs, today, onDone }: { accounts: MasterAccount[]; tabs: string[]; today: string; onDone: () => void }) {
  const qc = useQueryClient();
  const save = useServerFn(writeDepWd);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<Record<BoImportGroup, string>>({ deposit: "", withdraw: "", floating: "" });
  const [tab, setTab] = useState(today);
  const parsed = {
    deposit: useMemo(() => parseBox(text.deposit, accounts, "deposit", tab), [text.deposit, accounts, tab]),
    floating: useMemo(() => parseBox(text.floating, accounts, "floating", tab), [text.floating, accounts, tab]),
    withdraw: useMemo(() => parseBox(text.withdraw, accounts, "withdraw", tab), [text.withdraw, accounts, tab]),
  };
  const [status, setStatus] = useState<Record<BoImportGroup, { s: Status; msg?: string }>>({ deposit: { s: "idle" }, withdraw: { s: "idle" }, floating: { s: "idle" } });
  const running = IMPORT_GROUPS.some((k) => status[k].s === "saving");
  const anyData = IMPORT_GROUPS.some((k) => ok(parsed[k]));

  const show = () => {
    setStatus({ deposit: { s: "idle" }, withdraw: { s: "idle" }, floating: { s: "idle" } });
    setTab(today);
    setOpen(true);
  };

  const onPaste = (box: BoImportGroup, v: string) => {
    let k = box;
    try {
      const payload = JSON.parse(v) as BoPayload;
      const g = payload.importGroup ?? guessKind(payload.title ?? "");
      if (g && !text[g].trim()) k = g;
    } catch { /* ignore */ }
    setText((t) => ({ ...t, [k]: v }));
  };

  const runAll = async () => {
    for (const k of IMPORT_GROUPS) {
      const p = parsed[k];
      if (!ok(p) || !p || !("totals" in p)) { setStatus((s) => ({ ...s, [k]: { s: "skip", msg: "ไม่มีข้อมูล — ข้าม" } })); continue; }
      setStatus((s) => ({ ...s, [k]: { s: "saving" } }));
      try {
        const r = await save({ data: { kind: k, tab, totals: (k === "floating" ? [] : p.totals).map(({ name, amount }) => ({ name, amount })), ...(k === "withdraw" ? { creditCut: p.creditCut.amount } : k === "floating" ? { floating: p.floating.amount } : {}) } });
        setStatus((s) => ({ ...s, [k]: { s: "done", msg: `คอลัมน์ ${r.col} · ${r.written} บัญชี` } }));
      } catch (e) { setStatus((s) => ({ ...s, [k]: { s: "error", msg: (e as Error).message } })); }
    }
    qc.invalidateQueries({ queryKey: ["dashboard"] });
    qc.invalidateQueries({ queryKey: ["daySummary"] });
    onDone();
  };

  const finished = (IMPORT_GROUPS).every((k) => ["done", "skip", "error"].includes(status[k].s));

  return (
    <>
      <Button variant="outline" onClick={show} className="flex h-9 items-center gap-1 rounded-lg border border-border bg-card px-3 text-sm hover:bg-accent">
        <Download size={14} />ดึงยอดรายการฝาก - ถอน
      </Button>

      {open && (
        <div className="fixed inset-0 z-50 grid place-items-center overflow-auto bg-background/80 p-4 backdrop-blur-sm" onClick={() => !running && setOpen(false)}>
          <div className="my-auto w-full max-w-3xl rounded-2xl border border-border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-display text-xl font-bold">ดึงยอดรายการฝาก - ถอน</h3>
                <p className="mt-1 text-sm text-muted-foreground">จากเว็บหลังบ้าน → เลือกแท็บวันที่ตอนบันทึก</p>
              </div>
              <Button onClick={() => !running && setOpen(false)} className="rounded-lg border border-border px-3 py-1 text-sm text-muted-foreground hover:bg-accent disabled:opacity-50" disabled={running}>ปิด</Button>
            </div>

            <section className="mt-4 rounded-xl border border-border bg-background/50 p-3">
              <h4 className="mb-1 flex items-center gap-2 text-sm font-semibold"><Bookmark size={15} className="text-primary" />ขั้นที่ 1 · ติดตั้งบุ๊กมาร์ก (แทนตัวเดิม)</h4>
              <p className="mb-2 text-xs text-muted-foreground">ลากปุ่มด้านล่างไปวางที่แถบบุ๊กมาร์กของเบราว์เซอร์</p>
              <div className="grid gap-3 sm:grid-cols-3">
                {IMPORT_GROUPS.map((kind) => <div key={kind} className="min-w-0">
                  <BookmarkletLink kind={kind} />
                  <Button variant="outline" size="sm" className="mt-2 w-full" onClick={() => navigator.clipboard.writeText(BOOKMARKLETS[kind]).then(() => toast.success("คัดลอกโค้ดบุ๊กมาร์กแล้ว"))}><Bookmark size={14} />คัดลอกโค้ด</Button>
                </div>)}
              </div>
              <p className="mt-2 text-xs text-muted-foreground">เลือกวันที่และกรองกลุ่มบนเว็บต้นทางก่อนกด เพื่อลดจำนวนรายการที่เว็บต้องโหลด; บุ๊กมาร์กไม่โหลดหน้าอื่นเพิ่มเติม</p>
            </section>

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {(IMPORT_GROUPS).map((k) => (
                <Box key={k} kind={k} text={text[k]} parsed={parsed[k]} onChange={(v) => onPaste(k, v)} onClear={() => setText((t) => ({ ...t, [k]: "" }))} />
              ))}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                เลือกแท็บวันที่
                <select value={tab} onChange={(e) => setTab(e.target.value)} disabled={running} className="h-9 rounded-lg border border-input bg-background px-3 font-mono text-sm">
                  {(tabs.length ? tabs : [today]).map((t) => <option key={t} value={t}>{t}{t === today ? " (วันนี้)" : ""}</option>)}
                </select>
              </label>
              <Button onClick={runAll} disabled={!anyData || running} className="flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 font-medium text-primary-foreground disabled:opacity-50">
                {running ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}บันทึกกลุ่มที่วางข้อมูล
              </Button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">แทนที่เฉพาะกลุ่มที่วางข้อมูลในวันที่ {tab} โดยไม่เปลี่ยนยอดกลุ่มอื่น</p>

            {IMPORT_GROUPS.some((k) => status[k].s !== "idle") && (
              <ul className="mt-3 space-y-2">
                {(IMPORT_GROUPS).map((k) => {
                  const st = status[k];
                  const p = parsed[k];
                  const n = p && "totals" in p ? p.totals.length : 0;
                  return (
                    <li key={k} className="flex items-center gap-3 rounded-lg border border-border p-3 text-sm">
                      <span className="w-5">
                        {st.s === "saving" ? <Loader2 size={16} className="animate-spin text-primary" /> : st.s === "done" ? <CheckCircle2 size={16} className="text-primary" /> : st.s === "error" ? <XCircle size={16} className="text-destructive" /> : <Circle size={16} className="text-muted-foreground" />}
                      </span>
                      <span className="flex-1">{LABEL[k]}<span className="block text-xs text-muted-foreground">{st.msg ?? (ok(p) ? `${n} บัญชี · รอบันทึก` : "ไม่มีข้อมูล — จะข้าม")}</span></span>
                      <span className={`text-xs font-medium ${st.s === "done" ? "text-primary" : st.s === "error" ? "text-destructive" : "text-muted-foreground"}`}>{({ idle: "รอ", saving: "กำลังดึง…", done: "เสร็จแล้ว", error: "ผิดพลาด", skip: "ข้าม" })[st.s]}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </>
  );
}

function Box({ kind, text, parsed, onChange, onClear }: { kind: BoImportGroup; text: string; parsed: Parsed; onChange: (v: string) => void; onClear: () => void }) {
  const total = parsed && "totals" in parsed ? parsed.totals.reduce((s, t) => s + t.amount, 0) : 0;
  return (
    <section className="rounded-2xl border border-border bg-background/50 p-3">
      <div className="mb-2 flex items-center"><h4 className="mr-auto text-sm font-semibold">{LABEL[kind]}</h4>{text && <Button onClick={onClear} className="text-xs text-muted-foreground hover:text-foreground">ล้าง</Button>}</div>
      <textarea value={text} onChange={(e) => onChange(e.target.value)} rows={3} placeholder="วางที่นี่ (Ctrl+V)" className="w-full rounded-lg border border-input bg-background p-3 font-mono text-xs outline-none focus:ring-2 focus:ring-ring" />
      {parsed && "error" in parsed && <p className="mt-2 text-sm text-destructive">{parsed.error}</p>}
      {parsed && "totals" in parsed && (parsed.cols.accCol < 0 || parsed.cols.amtCol < 0 ? (
        <p className="mt-2 text-sm text-destructive">หาคอลัมน์บัญชีหรือยอดเงินไม่เจอ (หัวตาราง: {parsed.p.headers.join(", ")})</p>
      ) : (<>
        <p className="my-2 text-sm text-muted-foreground">{parsed.totals.reduce((s, t) => s + t.count, 0) + parsed.floating.count + parsed.creditCut.count} รายการ · ยอดบัญชี <span className="font-mono text-foreground">{fmtBaht(total)}</span> ฿</p>
        {kind !== "withdraw" && parsed.otherDates.count > 0 && <p className="mb-2 text-sm text-muted-foreground">เวลาเติมคนละวัน · ไม่รวม {parsed.otherDates.count} รายการ · {fmtBaht(parsed.otherDates.amount)} ฿</p>}
        <div className="max-h-40 overflow-auto">
          <table className="w-full text-sm">
            <tbody>{parsed.totals.map((t) => <tr key={t.name} className="border-t border-border"><td className="py-1">{t.name}</td><td className="text-right font-mono">{t.count}</td><td className="text-right font-mono">{fmtBaht(t.amount)}</td></tr>)}</tbody>
          </table>
        </div>
        {kind === "withdraw" && parsed.creditCut.count > 0 && <p className="mt-2 rounded-lg border border-border bg-secondary/40 p-2 text-sm">ตัดเครดิต (ไม่มีบัญชี ไม่เข้าบัญชีใด) · {parsed.creditCut.count} รายการ · <span className="font-mono">{fmtBaht(parsed.creditCut.amount)}</span> ฿</p>}
        {kind === "floating" && parsed.floating.count > 0 && <p className="mt-2 rounded-lg border border-border bg-secondary/40 p-2 text-sm">ฝากลอย SOS (ไม่มีบัญชี) · {parsed.floating.count} รายการ · <span className="font-mono">{fmtBaht(parsed.floating.amount)}</span> ฿</p>}
        {parsed.unmatched.length > 0 && (
          <div className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-xs">
            <p className="font-medium text-destructive">จับคู่ไม่ได้ {parsed.unmatched.length} รายการ (ไม่บันทึก)</p>
            <ul className="mt-1">{parsed.unmatched.map((u) => <li key={u.cell}>• {u.cell} — {fmtBaht(u.amount)}</li>)}</ul>
          </div>
        )}
      </>))}
    </section>
  );
}

// React blocks javascript: hrefs in JSX, so the bookmarklet URL is set directly on the element.
function BookmarkletLink({ kind }: { kind: BoImportGroup }) {
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => { ref.current?.setAttribute("href", BOOKMARKLETS[kind]); }, [kind]);
  return <a ref={ref} onClick={(e) => { e.preventDefault(); toast.info("ให้ลากปุ่มนี้ไปไว้ที่แถบบุ๊กมาร์ก"); }} className="inline-flex rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">📋 {LABEL[kind]}</a>;
}
