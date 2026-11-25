// ดึงยอดรายการฝาก - ถอน: bookmarklet from the back-office site → paste → write AD/AE of a daily tab.
// Lives on the home page; accounts/tabs are passed in so opening it costs no extra Sheets reads.
import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Bookmark, CheckCircle2, Circle, Download, Loader2, Save, XCircle } from "lucide-react";
import { addCrossDayPending, writeDepWd, writeFloatingImport } from "@/lib/admin.functions";
import { amtTone, fmtBaht, type MasterAccount } from "@/lib/ledger";
import { aggregate, BOOKMARKLET, crossDayEntries, DEPOSIT_BOOKMARKLET, filterCrossDay, filterDeposits, importDay, guessKind, type BoKind, type BoPayload } from "@/lib/backoffice";
import { directBookmarklet } from "@/lib/bo-push";
import { Button } from "@/components/ui/button";

type Status = "idle" | "saving" | "done" | "error" | "skip";
type Parsed = ReturnType<typeof parseBox>;

function parseBox(text: string, accounts: MasterAccount[], kind: BoKind, tab: string) {
  if (!text.trim()) return null;
  try {
    let p = JSON.parse(text) as BoPayload;
    if (!Array.isArray(p.rows) || !Array.isArray(p.headers)) throw new Error();
    if (kind === "deposit") { const day = importDay(tab); const xd = p.summed ? p.crossDay : filterCrossDay(p, day); p = { ...filterDeposits(p, day), ...(xd ? { crossDay: xd } : {}) }; }
    return { p, ...aggregate(p, accounts) };
  } catch (e) {
    return { error: e instanceof Error && e.message ? e.message : "ข้อความไม่ถูกต้อง — กดบุ๊กมาร์กบนเว็บหลังบ้านใหม่แล้ววางอีกครั้ง" } as const;
  }
}

const ok = (x: Parsed) => !!x && "totals" in x && ((x.cols.accCol >= 0 && x.cols.amtCol >= 0) || !!x.p.crossDay?.items?.length);
const LABEL: Record<BoKind, string> = { deposit: "รายการฝาก (AD)", withdraw: "รายการถอน (AE)" };

export function DepWdImport({ accounts, tabs, today, onDone }: { accounts: MasterAccount[]; tabs: string[]; today: string; onDone: () => void }) {
  const qc = useQueryClient();
  const save = useServerFn(writeDepWd);
  const saveCut = useServerFn(writeFloatingImport);
  const saveXd = useServerFn(addCrossDayPending);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<Record<BoKind, string>>({ deposit: "", withdraw: "" });
  const [tab, setTab] = useState(today);
  const parsed = {
    deposit: useMemo(() => parseBox(text.deposit, accounts, "deposit", tab), [text.deposit, accounts, tab]),
    withdraw: useMemo(() => parseBox(text.withdraw, accounts, "withdraw", tab), [text.withdraw, accounts, tab]),
  };
  const [status, setStatus] = useState<Record<BoKind, { s: Status; msg?: string }>>({ deposit: { s: "idle" }, withdraw: { s: "idle" } });
  const running = status.deposit.s === "saving" || status.withdraw.s === "saving";
  const anyData = (status.deposit.s !== "done" && ok(parsed.deposit)) || (status.withdraw.s !== "done" && ok(parsed.withdraw));
  const saving = useRef(false);

  const readBookmarkletClipboard = async (dayTab: string, requestedKind?: BoKind) => {
    try {
      const value = await navigator.clipboard.readText();
      const payload = JSON.parse(value) as BoPayload;
      const kind = payload?.depositFilter && !payload.creditCut ? "deposit"
        : payload?.creditCut && !payload.depositFilter ? "withdraw" : null;
      if (!kind || (requestedKind && requestedKind !== kind) || payload.summed !== true ||
        !Array.isArray(payload.headers) || !payload.headers.every((header) => typeof header === "string") ||
        !Array.isArray(payload.rows) || !payload.rows.every((row) => Array.isArray(row) && row.every((cell) => typeof cell === "string")) ||
        !ok(parseBox(value, accounts, kind, dayTab))) {
        throw new Error();
      }
      const capturedAt = payload.capturedAt;
      const captureDay = kind === "deposit" ? payload.depositFilter?.day : payload.withdrawalDay;
      const receipt = `depwd-import:${kind}:${dayTab}`;
      const fresh = typeof capturedAt === "number" && Number.isSafeInteger(capturedAt) &&
        capturedAt <= Date.now() && Date.now() - capturedAt <= 10 * 60_000;
      const previousCapture = Number(localStorage.getItem(receipt) ?? 0);
      if (fresh && captureDay === importDay(dayTab) && capturedAt > previousCapture && !saving.current) {
        saving.current = true;
        try {
          setText((current) => ({ ...current, [kind]: value }));
          if (await saveImport(kind, parseBox(value, accounts, kind, dayTab), dayTab, true)) {
            localStorage.setItem(receipt, String(capturedAt));
          }
          refreshImports();
        } finally {
          saving.current = false;
        }
      } else if (!fresh || captureDay !== importDay(dayTab)) {
        setText((current) => current[kind].trim() && !requestedKind ? current : { ...current, [kind]: value });
      }
    } catch {
      if (requestedKind) toast.error(requestedKind === "deposit"
        ? "รับยอดฝากไม่ได้ ตรวจวันที่ยอดฝากและสิทธิ์อ่านคลิปบอร์ด"
        : "ไม่พบยอดถอนจากบุ๊กมาร์ก หรือเบราว์เซอร์ยังไม่ได้อนุญาตให้อ่านคลิปบอร์ด");
    }
  };

  const show = () => {
    setTab(today);
    setOpen(true);
    void readBookmarkletClipboard(today);
  };

  const onPaste = (box: BoKind, v: string) => {
    let k = box;
    try {
      const g = guessKind((JSON.parse(v) as BoPayload).title ?? "");
      if (g && !text[g].trim()) k = g;
    } catch { /* ignore */ }
    setStatus((current) => ({ ...current, [k]: { s: "idle" } }));
    setText((t) => ({ ...t, [k]: v }));
  };

  const saveImport = async (k: BoKind, p: Parsed, tab: string, matchedOnly = false) => {
      if (!ok(p) || !p || !("totals" in p)) { setStatus((s) => ({ ...s, [k]: { s: "skip", msg: "ไม่มีข้อมูล — ข้าม" } })); return false; }
      setStatus((s) => ({ ...s, [k]: { s: "saving" } }));
      try {
        const r = p.cols.accCol >= 0 && p.cols.amtCol >= 0 ? await save({ data: { kind: k, tab, matchedOnly, totals: p.totals.map(({ name, amount }) => ({ name, amount })) } }) : { col: k === "deposit" ? "AD" : "AE", written: 0 };
        const cut = k === "withdraw" ? p.p.creditCut : undefined;
        let cutMsg = "";
        if (cut) {
          await saveCut({ data: { tab, total: cut.total, count: cut.count, kind: "creditCut" } });
          cutMsg = ` · ตัดเครดิต ${cut.count} รายการ ${fmtBaht(cut.total)} ฿`;
        }
        const fl = k === "deposit" ? p.p.floating : undefined;
        if (fl) {
          const fr = await saveCut({ data: { tab, total: fl.total, count: fl.count } });
          cutMsg = ` · ฝากลอย SOS ${fl.count} รายการ ${fmtBaht(fl.total)} ฿${fr.replaced ? " (แทนที่ยอดเดิมของวันนี้ ไม่บวกซ้ำ)" : ""}`;
        }
        const xd = k === "deposit" ? p.p.crossDay?.items : undefined;
        if (xd?.length) {
          const xr = await saveXd({ data: { tab, author: "นำเข้าฝาก", items: crossDayEntries(xd, accounts).map(({ xferDay, doneDay, xferTime, doneTime, amount, name, ref }) => ({ xferDay, doneDay, xferTime, doneTime, amount, name, ref })) } });
          cutMsg += ` · คงค้างข้ามวัน ลงใหม่ ${xr.added} แถว${xr.skipped ? ` (มีแล้ว ${xr.skipped})` : ""}${xr.missing.length ? ` · แท็บ ${xr.missing.join(", ")} ยังไม่มี — สร้างแท็บแล้วนำเข้าอีกครั้ง` : ""}${xr.unresolved.length ? ` · ยังไม่ลง ${xr.unresolved.join(", ")}` : ""}`;
        }
        setStatus((s) => ({ ...s, [k]: { s: "done", msg: `คอลัมน์ ${r.col} · ${r.written} บัญชี${cutMsg}` } }));
        return true;
      } catch (e) {
        setStatus((s) => ({ ...s, [k]: { s: "error", msg: (e as Error).message } }));
        return false;
      }
  };

  const runAll = async () => {
    if (saving.current) return;
    saving.current = true;
    try {
      for (const kind of ["deposit", "withdraw"] as const) {
        if (status[kind].s !== "done") await saveImport(kind, parsed[kind], tab);
      }
      refreshImports();
    } finally {
      saving.current = false;
    }
  };

  const refreshImports = () => {
    qc.invalidateQueries({ queryKey: ["dashboard"] });
    qc.invalidateQueries({ queryKey: ["daySummary"] });
    qc.invalidateQueries({ queryKey: ["monthly"] });
    qc.invalidateQueries({ queryKey: ["pending"] });
    onDone();
  };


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
              <button onClick={() => !running && setOpen(false)} className="rounded-lg border border-border px-3 py-1 text-sm text-muted-foreground hover:bg-accent disabled:opacity-50" disabled={running}>ปิด</button>
            </div>

            <DirectInstall />

            <section className="mt-4 rounded-xl border border-border bg-background/50 p-3">
              <h4 className="mb-1 flex items-center gap-2 text-sm font-semibold"><Bookmark size={15} className="text-primary-soft" />วิธีเดิม · คัดลอกแล้วกลับมากดบันทึก</h4>
              <p className="mb-2 text-xs text-muted-foreground">ลากปุ่มด้านล่างไปวางที่แถบบุ๊กมาร์กของเบราว์เซอร์</p>
              <div className="flex flex-wrap gap-2"><BookmarkletLink kind="deposit" /><BookmarkletLink kind="withdraw" /></div>
              <p className="mt-2 text-xs text-muted-foreground">ถ้าลากไม่ได้: คลิกขวาที่แถบบุ๊กมาร์ก → เพิ่มหน้า → ตั้งชื่อ "ดึงไปตารางเทพ" แล้ววางโค้ดนี้ในช่อง URL</p>
              <div className="mt-2 flex flex-wrap gap-2">{(["deposit", "withdraw"] as const).map((kind) => <Button key={kind} variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(kind === "deposit" ? DEPOSIT_BOOKMARKLET : BOOKMARKLET).then(() => toast.success("คัดลอกโค้ดบุ๊กมาร์กแล้ว"))}>คัดลอกโค้ด{kind === "deposit" ? "ฝาก" : "ถอน"}</Button>)}</div>
              <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
                <li>เปิดหน้า "รายการเติมเงิน" เลือกวันที่ กด GO แล้วกดบุ๊กมาร์กฝากปกติ → ระบุวันตามเวลาเติม → เปิดหน้าต่างนี้เพื่อตรวจยอดที่นำเข้า</li>
                <li>เปิดหน้า "รายการถอน" เลือกวันที่ กด GO แล้วกดบุ๊กมาร์กถอน จากนั้นเปิดหน้าต่างนี้เพื่อตรวจยอดที่นำเข้า</li>
                <li>บุ๊กมาร์กรุ่นล่าสุดจะบันทึกอัตโนมัติเมื่อวันที่ตรงกับแท็บที่เลือก</li>
              </ol>
            </section>

            <div className="mt-4 flex flex-wrap gap-2">
              {(["deposit", "withdraw"] as const).map((kind) => (
                <Button key={kind} variant="outline" size="sm" disabled={running} onClick={() => void readBookmarkletClipboard(tab, kind)}>
                  {kind === "deposit" ? "รับยอดฝากที่ดึงแล้ว" : "รับยอดถอนที่ดึงแล้ว"}
                </Button>
              ))}
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {(["deposit", "withdraw"] as const).map((k) => (
                <Box key={k} kind={k} text={text[k]} parsed={parsed[k]} onChange={(v) => onPaste(k, v)} onClear={() => setText((t) => ({ ...t, [k]: "" }))} />
              ))}
            </div>


            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                เลือกแท็บวันที่
                <select value={tab} onChange={(e) => setTab(e.target.value)} disabled={running} className="h-9 rounded-lg border border-input bg-background px-3 font-mono text-sm">
                  {(tabs.length ? tabs : [today]).map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </label>
              <button onClick={runAll} disabled={!anyData || running} className="flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 font-medium text-primary-foreground disabled:bg-secondary disabled:text-muted-foreground">
                {running ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}บันทึกฝาก+ถอนพร้อมกัน
              </button>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">บันทึกอัตโนมัติจะแทนเฉพาะยอดของบัญชีที่จับคู่ได้ในแท็บ {tab}</p>

            {(status.deposit.s !== "idle" || status.withdraw.s !== "idle") && (
              <ul className="mt-3 space-y-2">
                {(["deposit", "withdraw"] as const).map((k) => {
                  const st = status[k];
                  const p = parsed[k];
                  const n = p && "totals" in p ? p.totals.length : 0;
                  return (
                    <li key={k} className="flex items-center gap-3 rounded-lg border border-border p-3 text-sm">
                      <span className="w-5">
                        {st.s === "saving" ? <Loader2 size={16} className="animate-spin text-primary-soft" /> : st.s === "done" ? <CheckCircle2 size={16} className="text-success" /> : st.s === "error" ? <XCircle size={16} className="text-destructive" /> : <Circle size={16} className="text-muted-foreground" />}
                      </span>
                      <span className="flex-1">{LABEL[k]}<span className="block text-xs text-muted-foreground">{st.msg ?? (ok(p) ? `${n} บัญชี · รอบันทึก` : "ไม่มีข้อมูล — จะข้าม")}</span></span>
                      <span className={`text-xs font-medium ${st.s === "done" ? "text-success" : st.s === "error" ? "text-destructive" : "text-muted-foreground"}`}>{({ idle: "รอ", saving: "กำลังดึง…", done: "เสร็จแล้ว", error: "ผิดพลาด", skip: "ข้าม" })[st.s]}</span>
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

function Box({ kind, text, parsed, onChange, onClear }: { kind: BoKind; text: string; parsed: Parsed; onChange: (v: string) => void; onClear: () => void }) {
  const total = parsed && "totals" in parsed ? parsed.totals.reduce((s, t) => s + t.amount, 0) : 0;
  return (
    <section className="rounded-2xl border border-border bg-background/50 p-3">
      <div className="mb-2 flex items-center"><h4 className="mr-auto text-sm font-semibold">{LABEL[kind]}</h4>{text && <button onClick={onClear} className="text-xs text-muted-foreground hover:text-foreground">ล้าง</button>}</div>
      <textarea value={text} onChange={(e) => onChange(e.target.value)} rows={3} placeholder="วางที่นี่ (Ctrl+V)" className="w-full rounded-lg border border-input bg-background p-3 font-mono text-xs outline-none focus:ring-2 focus:ring-ring" />
      {parsed && "error" in parsed && <p className="mt-2 text-sm text-destructive">{parsed.error}</p>}
      {parsed && "totals" in parsed && ((parsed.cols.accCol < 0 || parsed.cols.amtCol < 0) && !parsed.p.crossDay?.items?.length ? (
        <p className="mt-2 text-sm text-destructive">หาคอลัมน์บัญชีหรือยอดเงินไม่เจอ (หัวตาราง: {parsed.p.headers.join(", ")})</p>
      ) : (<>
        {parsed.p.depositFilter && <p className="mt-2 text-xs text-muted-foreground">เวลาเติม {parsed.p.depositFilter.day} · ตัดออก {parsed.p.depositFilter.excluded} รายการ</p>}
        {parsed.p.crossDay && parsed.p.crossDay.count > 0 && <p className="mt-2 rounded-lg border border-destructive/50 bg-destructive/10 p-2 text-sm font-medium text-destructive">⚠ มียอดโอนข้ามวันหรือรอเติม {fmtBaht(parsed.p.crossDay.total)} บาท ({parsed.p.crossDay.count} รายการ) — บันทึก +ยอดในวันโอนแม้ยังไม่สำเร็จ และลง −ยอดเมื่อดึงและบันทึกวันสำเร็จ (ไม่ลงซ้ำ)</p>}
        {parsed.p.floating && <p className="mt-2 text-xs text-muted-foreground">ฝากลอย SOS {parsed.p.floating.count} รายการ · รวม <span className={`font-mono ${amtTone(parsed.p.floating.total)}`}>+{fmtBaht(parsed.p.floating.total)}</span> ฿ — บันทึกพร้อมยอดฝาก ไม่เข้าบัญชีใด</p>}
        {parsed.p.creditCut && <p className="mt-2 text-xs text-destructive">ตัดเครดิต (ไม่มีเลขบัญชี) {parsed.p.creditCut.count} รายการ · รวม <span className={`font-mono ${amtTone(-Math.abs(parsed.p.creditCut.total))}`}>{fmtBaht(parsed.p.creditCut.total)}</span> ฿ — บันทึกแยก ไม่เข้าบัญชีใด</p>}
        <p className="my-2 text-sm text-muted-foreground">{parsed.p.summed ? `${parsed.totals.reduce((s, t) => s + t.count, 0)} รายการ` : `${parsed.p.rows.length} แถว`} · รวม <span className={`font-mono text-foreground ${amtTone(total)}`}>{fmtBaht(total)}</span> ฿</p>
        <div className="max-h-40 overflow-auto">
          <table className="w-full text-sm">
            <tbody>{parsed.totals.map((t) => <tr key={t.name} className="border-t border-border"><td className="py-1">{t.name}</td><td className="text-right font-mono">{t.count}</td><td className={`text-right font-mono ${amtTone(t.amount)}`}>{fmtBaht(t.amount)}</td></tr>)}</tbody>
          </table>
        </div>
        {parsed.unmatched.length > 0 && (
          <div className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-2 text-xs">
            <p className="font-medium text-destructive">จับคู่ไม่ได้ {parsed.unmatched.length} รายการ (ไม่บันทึก)</p>
            <ul className="mt-1">{parsed.unmatched.map((u) => <li key={u.cell}>• {u.cell} — <span className={amtTone(u.amount)}>{fmtBaht(u.amount)}</span></li>)}</ul>
          </div>
        )}
      </>))}
    </section>
  );
}

function DirectInstall() {
  const [origin, setOrigin] = useState("");
  useEffect(() => setOrigin(window.location.origin), []);
  return (
    <section className="mt-4 rounded-xl border border-border bg-background/50 p-3">
      <h4 className="mb-1 flex items-center gap-2 text-sm font-semibold"><Bookmark size={15} className="text-primary-soft" />บันทึกตรงจากเว็บหลังบ้าน (คลิกเดียว)</h4>
      <p className="mb-2 text-xs text-muted-foreground">ลากปุ่ม ฝาก และ ถอน ไปไว้ที่แถบบุ๊กมาร์ก เข้าสู่ระบบตารางเทพไว้ แล้วกดปุ่มนั้นบนหน้า WingClub ได้เลย ไม่ต้องกลับมากดบันทึก</p>
      <div className="flex flex-wrap gap-2">
        <DirectBookmarkletLink kind="deposit" origin={origin} />
        <DirectBookmarkletLink kind="withdraw" origin={origin} />
      </div>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
        <li>ลาก "ฝาก" และ "ถอน" ไปที่แถบบุ๊กมาร์กครั้งเดียว ถ้าลากไม่ได้ ให้คัดลอกโค้ดแล้วสร้างบุ๊กมาร์กเอง</li>
        <li>เปิดหน้ารายการเติมเงิน เลือกวันเดียว กด GO แล้วกดบุ๊กมาร์ก ฝาก — ยอดเข้าคอลัมน์ AD ของแท็บวันนั้นทันที</li>
        <li>เปิดหน้ารายการถอน เลือกวันเดียว กด GO แล้วกดบุ๊กมาร์ก ถอน — ยอดถอนติดลบเข้าคอลัมน์ AE ของแท็บวันนั้น แถว CC2PAY ไม่ถูกเขียนเพราะนำเข้าจาก CSV แล้ว</li>
        <li>ผลขึ้นบนหน้า WingClub ถ้ายังไม่เข้าสู่ระบบ ให้ใส่รหัสในหน้าต่างตารางเทพ แล้วกดบุ๊กมาร์กอีกครั้ง</li>
      </ol>
      <div className="mt-2 flex flex-wrap gap-2">{(["deposit", "withdraw"] as const).map((kind) => <Button key={kind} variant="outline" size="sm" onClick={() => navigator.clipboard.writeText(directBookmarklet(kind, origin)).then(() => toast.success(kind === "deposit" ? "คัดลอกบุ๊กมาร์กฝากแล้ว" : "คัดลอกบุ๊กมาร์กถอนแล้ว"))}>คัดลอกบุ๊กมาร์ก{kind === "deposit" ? "ฝาก" : "ถอน"}</Button>)}</div>
    </section>
  );
}

// React blocks javascript: hrefs in JSX, so the bookmarklet URL is set directly on the element.
function DirectBookmarkletLink({ kind, origin }: { kind: BoKind; origin: string }) {
  const code = directBookmarklet(kind, origin);
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => { ref.current?.setAttribute("href", code); }, [code]);
  const label = kind === "deposit" ? "ฝาก" : "ถอน";
  return <a ref={ref} draggable onClick={(e) => { e.preventDefault(); toast.info("ให้ลากปุ่มนี้ไปไว้ที่แถบบุ๊กมาร์ก"); }} className="inline-flex rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">{label}</a>;
}

function BookmarkletLink({ kind }: { kind: BoKind }) {
  const code = kind === "deposit" ? DEPOSIT_BOOKMARKLET : BOOKMARKLET;
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => { ref.current?.setAttribute("href", code); }, [code]);
  return <a ref={ref} onClick={(e) => { e.preventDefault(); toast.info("ให้ลากปุ่มนี้ไปไว้ที่แถบบุ๊กมาร์ก"); }} className="inline-flex rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">📋 {kind === "deposit" ? "ฝากปกติ" : "รายการถอน"}</a>;
}
