import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Bookmark, CheckCircle2, Circle, Loader2, Save, XCircle } from "lucide-react";
import { Nav } from "@/components/Nav";
import { getDashboard } from "@/lib/slip.functions";
import { getDaySummary, writeDepWd } from "@/lib/admin.functions";
import { fmtBaht } from "@/lib/ledger";
import { aggregate, BOOKMARKLET, guessKind, type BoKind, type BoPayload } from "@/lib/backoffice";

const dashQuery = queryOptions({ queryKey: ["dashboard"], queryFn: () => getDashboard(), staleTime: 60_000, retry: false });

export const Route = createFileRoute("/import")({
  head: () => ({
    meta: [
      { title: "ดึงรายการฝาก/ถอน — ตารางเทพ" },
      { name: "description", content: "ดึงยอดฝากและถอนรายบัญชีจากเว็บหลังบ้านด้วยบุ๊กมาร์ก แล้วบันทึกลงแท็บวันนี้" },
      { property: "og:title", content: "ดึงรายการฝาก/ถอน — ตารางเทพ" },
      { property: "og:description", content: "นำยอดฝาก/ถอนจากเว็บหลังบ้านเข้าตารางเทพ" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(dashQuery),
  component: ImportPage,
});

type Status = "idle" | "saving" | "done" | "error" | "skip";
type Parsed = ReturnType<typeof parseBox>;
function parseBox(text: string, accounts: Parameters<typeof aggregate>[1]) {
  if (!text.trim()) return null;
  try {
    const p = JSON.parse(text) as BoPayload;
    if (!Array.isArray(p.rows) || !Array.isArray(p.headers)) throw new Error();
    return { p, ...aggregate(p, accounts) };
  } catch { return { error: "ข้อความไม่ถูกต้อง — กดบุ๊กมาร์กบนเว็บหลังบ้านใหม่แล้ววางอีกครั้ง" } as const; }
}
const ok = (x: Parsed) => !!x && "totals" in x && x.cols.accCol >= 0 && x.cols.amtCol >= 0;
const LABEL: Record<BoKind, string> = { deposit: "รายการฝาก (AD)", withdraw: "รายการถอน (AE)" };

function ImportPage() {
  const { data } = useSuspenseQuery(dashQuery);
  const qc = useQueryClient();
  const save = useServerFn(writeDepWd);
  const daySum = useServerFn(getDaySummary);
  const [text, setText] = useState<Record<BoKind, string>>({ deposit: "", withdraw: "" });
  const parsed = {
    deposit: useMemo(() => parseBox(text.deposit, data.accounts), [text.deposit, data.accounts]),
    withdraw: useMemo(() => parseBox(text.withdraw, data.accounts), [text.withdraw, data.accounts]),
  };
  const [open, setOpen] = useState(false);
  const [tabs, setTabs] = useState<string[]>([]);
  const [tab, setTab] = useState(data.today);
  const [status, setStatus] = useState<Record<BoKind, { s: Status; msg?: string }>>({ deposit: { s: "idle" }, withdraw: { s: "idle" } });
  const running = status.deposit.s === "saving" || status.withdraw.s === "saving";

  const onPaste = (box: BoKind, v: string) => {
    let k = box;
    try { const g = guessKind((JSON.parse(v) as BoPayload).title ?? ""); if (g && !text[g].trim()) k = g; } catch { /* ignore */ }
    setText((t) => ({ ...t, [k]: v }));
  };

  const openDialog = async () => {
    setStatus({ deposit: { s: "idle" }, withdraw: { s: "idle" } });
    setOpen(true);
    try { const r = await daySum({ data: { tab: "" } }); setTabs(r.tabs); if (!r.tabs.includes(tab)) setTab(r.tabs[0] ?? data.today); } catch (e) { toast.error((e as Error).message); }
  };

  const runAll = async () => {
    for (const k of ["deposit", "withdraw"] as const) {
      const p = parsed[k];
      if (!ok(p) || !p || !("totals" in p)) { setStatus((s) => ({ ...s, [k]: { s: "skip", msg: "ไม่มีข้อมูล — ข้าม" } })); continue; }
      setStatus((s) => ({ ...s, [k]: { s: "saving" } }));
      try {
        const r = await save({ data: { kind: k, tab, totals: p.totals.map(({ name, amount }) => ({ name, amount })) } });
        setStatus((s) => ({ ...s, [k]: { s: "done", msg: `คอลัมน์ ${r.col} · ${r.written} บัญชี` } }));
      } catch (e) { setStatus((s) => ({ ...s, [k]: { s: "error", msg: (e as Error).message } })); }
    }
    qc.invalidateQueries({ queryKey: ["dashboard"] });
  };
  const finished = (["deposit", "withdraw"] as const).every((k) => ["done", "skip", "error"].includes(status[k].s));
  const anyData = ok(parsed.deposit) || ok(parsed.withdraw);

  return (
    <div className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6">
      <Nav />
      <h1 className="font-display text-3xl font-bold">ดึงรายการฝาก/ถอน</h1>
      <p className="mt-1 text-sm text-muted-foreground">จากเว็บหลังบ้าน → เลือกแท็บวันที่ตอนบันทึก</p>

      <section className="mt-5 rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-2 flex items-center gap-2 font-semibold"><Bookmark size={16} className="text-primary" />ขั้นที่ 1 · ติดตั้งบุ๊กมาร์ก (ครั้งเดียว)</h2>
        <p className="mb-3 text-sm text-muted-foreground">ลากปุ่มด้านล่างไปวางที่แถบบุ๊กมาร์กของเบราว์เซอร์</p>
        <BookmarkletLink />
        <p className="mt-3 text-sm text-muted-foreground">ถ้าลากไม่ได้: คลิกขวาที่แถบบุ๊กมาร์ก → เพิ่มหน้า → ตั้งชื่อ "ดึงไปตารางเทพ" แล้ววางโค้ดนี้ในช่อง URL</p>
        <button onClick={() => navigator.clipboard.writeText(BOOKMARKLET).then(() => toast.success("คัดลอกโค้ดบุ๊กมาร์กแล้ว"))} className="mt-2 rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-accent">คัดลอกโค้ดบุ๊กมาร์ก</button>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>เปิดหน้า "รายการเติมเงิน" เลือกวันที่ กด GO แล้วกดบุ๊กมาร์ก → วางในช่องรายการฝาก</li>
          <li>เปิดหน้า "รายการถอน" ทำเหมือนกัน → วางในช่องรายการถอน</li>
          <li>กด "บันทึกฝาก+ถอนพร้อมกัน" แล้วเลือกวันที่</li>
        </ol>
      </section>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        {(["deposit", "withdraw"] as const).map((k) => <Box key={k} kind={k} text={text[k]} parsed={parsed[k]} onChange={(v) => onPaste(k, v)} onClear={() => setText((t) => ({ ...t, [k]: "" }))} />)}
      </div>

      <div className="mt-4 flex justify-end">
        <button onClick={openDialog} disabled={!anyData} className="flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 font-medium text-primary-foreground disabled:opacity-50"><Save size={16} />บันทึกฝาก+ถอนพร้อมกัน</button>
      </div>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-background/80 p-4 backdrop-blur-sm" onClick={() => !running && setOpen(false)}>
          <div className="w-full max-w-md rounded-2xl border border-border bg-card p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="font-display text-xl font-bold">บันทึกฝาก + ถอน</h3>
            <label className="mt-4 block text-sm text-muted-foreground">เลือกแท็บวันที่</label>
            <select value={tab} onChange={(e) => setTab(e.target.value)} disabled={running} className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 font-mono">
              {(tabs.length ? tabs : [data.today]).map((t) => <option key={t} value={t}>{t}{t === data.today ? " (วันนี้)" : ""}</option>)}
            </select>
            <p className="mt-2 text-xs text-muted-foreground">ค่าเดิมในคอลัมน์ AD / AE ของแท็บนี้จะถูกแทนที่</p>
            <ul className="mt-4 space-y-2">
              {(["deposit", "withdraw"] as const).map((k) => {
                const st = status[k];
                const p = parsed[k];
                const n = p && "totals" in p ? p.totals.length : 0;
                return (
                  <li key={k} className="flex items-center gap-3 rounded-lg border border-border p-3 text-sm">
                    <span className="w-5">
                      {st.s === "saving" ? <Loader2 size={16} className="animate-spin text-primary" /> : st.s === "done" ? <CheckCircle2 size={16} className="text-primary" /> : st.s === "error" ? <XCircle size={16} className="text-destructive" /> : <Circle size={16} className="text-muted-foreground" />}
                    </span>
                    <span className="flex-1">{LABEL[k]}<span className="block text-xs text-muted-foreground">{st.msg ?? (ok(p) ? `${n} บัญชี · รอบันทึก` : "ไม่มีข้อมูล — จะข้าม")}</span></span>
                    <span className={`text-xs font-medium ${st.s === "done" ? "text-primary" : st.s === "error" ? "text-destructive" : "text-muted-foreground"}`}>{{ idle: "รอ", saving: "กำลังดึง…", done: "เสร็จแล้ว", error: "ผิดพลาด", skip: "ข้าม" }[st.s]}</span>
                  </li>
                );
              })}
            </ul>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setOpen(false)} disabled={running} className="rounded-lg border border-border px-4 py-2 text-sm disabled:opacity-50">{finished ? "ปิด" : "ยกเลิก"}</button>
              {!finished && <button onClick={runAll} disabled={running} className="flex items-center gap-1 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-50">{running ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}เริ่มบันทึก</button>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Box({ kind, text, parsed, onChange, onClear }: { kind: BoKind; text: string; parsed: Parsed; onChange: (v: string) => void; onClear: () => void }) {
  const total = parsed && "totals" in parsed ? parsed.totals.reduce((s, t) => s + t.amount, 0) : 0;
  return (
    <section className="rounded-2xl border border-border bg-card p-4">
      <div className="mb-2 flex items-center"><h2 className="mr-auto font-semibold">{LABEL[kind]}</h2>{text && <button onClick={onClear} className="text-xs text-muted-foreground hover:text-foreground">ล้าง</button>}</div>
      <textarea value={text} onChange={(e) => onChange(e.target.value)} rows={3} placeholder="วางที่นี่ (Ctrl+V)" className="w-full rounded-lg border border-input bg-background p-3 font-mono text-xs outline-none focus:ring-2 focus:ring-ring" />
      {parsed && "error" in parsed && <p className="mt-2 text-sm text-destructive">{parsed.error}</p>}
      {parsed && "totals" in parsed && (parsed.cols.accCol < 0 || parsed.cols.amtCol < 0 ? (
        <p className="mt-2 text-sm text-destructive">หาคอลัมน์บัญชีหรือยอดเงินไม่เจอ (หัวตาราง: {parsed.p.headers.join(", ")})</p>
      ) : (<>
        <p className="my-2 text-sm text-muted-foreground">{parsed.p.summed ? `${parsed.totals.reduce((s, t) => s + t.count, 0)} รายการ` : `${parsed.p.rows.length} แถว`} · รวม <span className="font-mono text-foreground">{fmtBaht(total)}</span> ฿</p>
        <table className="w-full text-sm">
          <tbody>{parsed.totals.map((t) => <tr key={t.name} className="border-t border-border"><td className="py-1">{t.name}</td><td className="text-right font-mono">{t.count}</td><td className="text-right font-mono">{fmtBaht(t.amount)}</td></tr>)}</tbody>
        </table>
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
function BookmarkletLink() {
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => { ref.current?.setAttribute("href", BOOKMARKLET); }, []);
  return <a ref={ref} onClick={(e) => { e.preventDefault(); toast.info("ให้ลากปุ่มนี้ไปไว้ที่แถบบุ๊กมาร์ก"); }} className="inline-flex rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">📋 ดึงไปตารางเทพ</a>;
}
