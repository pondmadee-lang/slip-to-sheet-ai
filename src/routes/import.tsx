import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Bookmark, Loader2, Save } from "lucide-react";
import { Nav } from "@/components/Nav";
import { getDashboard } from "@/lib/slip.functions";
import { writeDepWd } from "@/lib/admin.functions";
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

function ImportPage() {
  const { data } = useSuspenseQuery(dashQuery);
  const qc = useQueryClient();
  const save = useServerFn(writeDepWd);
  const [text, setText] = useState("");
  const [kind, setKind] = useState<BoKind>("withdraw");
  const [busy, setBusy] = useState(false);

  const parsed = useMemo(() => {
    if (!text.trim()) return null;
    try {
      const p = JSON.parse(text) as BoPayload;
      if (!Array.isArray(p.rows) || !Array.isArray(p.headers)) throw new Error();
      return { p, ...aggregate(p, data.accounts) };
    } catch { return { error: "ข้อความไม่ถูกต้อง — กดบุ๊กมาร์กบนเว็บหลังบ้านใหม่แล้ววางอีกครั้ง" } as const; }
  }, [text, data.accounts]);

  const onPaste = (v: string) => {
    setText(v);
    try { setKind(guessKind((JSON.parse(v) as BoPayload).title ?? "")); } catch { /* ignore */ }
  };

  const total = parsed && "totals" in parsed ? parsed.totals.reduce((s, t) => s + t.amount, 0) : 0;

  const submit = async () => {
    if (!parsed || !("totals" in parsed)) return;
    const label = kind === "deposit" ? "รายการฝาก (AD)" : "รายการถอน (AE)";
    if (!confirm(`บันทึก ${label} ของ ${parsed.totals.length} บัญชี ลงแท็บ ${data.today}? ค่าเดิมในคอลัมน์นี้จะถูกแทนที่`)) return;
    setBusy(true);
    try {
      const r = await save({ data: { kind, totals: parsed.totals.map(({ name, amount }) => ({ name, amount })) } });
      toast.success(`บันทึกคอลัมน์ ${r.col} แท็บ ${r.tab} แล้ว ${r.written} บัญชี`);
      setText("");
      qc.invalidateQueries({ queryKey: ["dashboard"] });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 pb-16 pt-6 sm:px-6">
      <Nav />
      <h1 className="font-display text-3xl font-bold">ดึงรายการฝาก/ถอน</h1>
      <p className="mt-1 text-sm text-muted-foreground">จากเว็บหลังบ้าน → แท็บวันนี้ <span className="font-mono text-foreground">{data.today}</span></p>

      <section className="mt-5 rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-2 flex items-center gap-2 font-semibold"><Bookmark size={16} className="text-primary" />ขั้นที่ 1 · ติดตั้งบุ๊กมาร์ก (ครั้งเดียว)</h2>
        <p className="mb-3 text-sm text-muted-foreground">ลากปุ่มด้านล่างไปวางที่แถบบุ๊กมาร์กของเบราว์เซอร์</p>
        <BookmarkletLink />
        <p className="mt-3 text-sm text-muted-foreground">ถ้าลากไม่ได้: คลิกขวาที่แถบบุ๊กมาร์ก → เพิ่มหน้า → ตั้งชื่อ "ดึงไปตารางเทพ" แล้ววางโค้ดนี้ในช่อง URL</p>
        <button onClick={() => navigator.clipboard.writeText(BOOKMARKLET).then(() => toast.success("คัดลอกโค้ดบุ๊กมาร์กแล้ว"))} className="mt-2 rounded-lg border border-border px-3 py-1.5 text-xs hover:bg-accent">คัดลอกโค้ดบุ๊กมาร์ก</button>
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>เปิดเว็บหลังบ้าน หน้า "รายการถอน" หรือ "รายการเติมเงิน" เลือกวันที่ แล้วกด GO</li>
          <li>ตั้งให้แสดงทุกรายการ (ถ้ามีตัวเลือกจำนวนต่อหน้า) แล้วกดบุ๊กมาร์ก "ดึงไปตารางเทพ"</li>
          <li>กลับมาหน้านี้ แล้ววางในช่องด้านล่าง</li>
        </ol>
      </section>

      <section className="mt-4 rounded-2xl border border-border bg-card p-4">
        <h2 className="mb-2 font-semibold">ขั้นที่ 2 · วางข้อมูล</h2>
        <textarea value={text} onChange={(e) => onPaste(e.target.value)} rows={4} placeholder="วางที่นี่ (Ctrl+V)" className="w-full rounded-lg border border-input bg-background p-3 font-mono text-xs outline-none focus:ring-2 focus:ring-ring" />
        {parsed && "error" in parsed && <p className="mt-2 text-sm text-destructive">{parsed.error}</p>}
      </section>

      {parsed && "totals" in parsed && (
        <section className="mt-4 rounded-2xl border border-border bg-card p-4">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 className="mr-auto font-semibold">ขั้นที่ 3 · ตรวจและบันทึก</h2>
            <div className="flex gap-1 rounded-lg bg-secondary p-1 text-sm">
              {(["deposit", "withdraw"] as const).map((k) => <button key={k} onClick={() => setKind(k)} className={`rounded-md px-3 py-1 ${kind === k ? "bg-primary text-primary-foreground" : ""}`}>{k === "deposit" ? "รายการฝาก" : "รายการถอน"}</button>)}
            </div>
            <button onClick={submit} disabled={busy || !parsed.totals.length} className="flex items-center gap-1 rounded-lg bg-primary px-4 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-50">{busy ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}บันทึก</button>
          </div>
          {parsed.cols.accCol < 0 || parsed.cols.amtCol < 0 ? (
            <p className="text-sm text-destructive">หาคอลัมน์บัญชีหรือยอดเงินไม่เจอ (หัวตาราง: {parsed.p.headers.join(", ")})</p>
          ) : (<>
            <p className="mb-2 text-sm text-muted-foreground">{parsed.p.rows.length} แถว · ใช้คอลัมน์ "{parsed.p.headers[parsed.cols.accCol]}" และ "{parsed.p.headers[parsed.cols.amtCol]}" · รวม <span className="font-mono text-foreground">{fmtBaht(total)}</span> ฿</p>
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">บัญชี</th><th className="text-right">รายการ</th><th className="text-right">ยอดรวม</th></tr></thead>
              <tbody>{parsed.totals.map((t) => <tr key={t.name} className="border-t border-border"><td className="py-1.5">{t.name}</td><td className="text-right font-mono">{t.count}</td><td className="text-right font-mono">{fmtBaht(t.amount)}</td></tr>)}</tbody>
            </table>
            {parsed.unmatched.length > 0 && (
              <div className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm">
                <p className="font-medium text-destructive">จับคู่บัญชีไม่ได้ {parsed.unmatched.length} รายการ (จะไม่ถูกบันทึก)</p>
                <ul className="mt-1 space-y-0.5">{parsed.unmatched.map((u) => <li key={u.cell}>• {u.cell} — {fmtBaht(u.amount)}</li>)}</ul>
              </div>
            )}
          </>)}
        </section>
      )}
    </div>
  );
}

// React blocks javascript: hrefs in JSX, so the bookmarklet URL is set directly on the element.
function BookmarkletLink() {
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => { ref.current?.setAttribute("href", BOOKMARKLET); }, []);
  return <a ref={ref} onClick={(e) => { e.preventDefault(); toast.info("ให้ลากปุ่มนี้ไปไว้ที่แถบบุ๊กมาร์ก"); }} className="inline-flex rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground">📋 ดึงไปตารางเทพ</a>;
}
