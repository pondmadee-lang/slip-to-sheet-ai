import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { CheckCircle2, XCircle, AlertTriangle, Clock3, RefreshCw } from "lucide-react";
import { Nav } from "@/components/Nav";
import { CarryButton } from "@/components/CarryButton";
import { DepWdImport } from "@/components/DepWdImport";
import { Button } from "@/components/ui/button";
import { getClosingReport, inspectBalanceBot, connectBalanceBot } from "@/lib/closing.functions";
import type { BalanceBotSetup } from "@/lib/balance-setup.server";
import { getDashboard } from "@/lib/slip.functions";
import { bankClass } from "@/lib/bankStyle";
import { fmtBaht } from "@/lib/ledger";

const reportQuery = (tab: string) => queryOptions({ queryKey: ["daily-closing", tab], queryFn: () => getClosingReport({ data: { tab } }), staleTime: 0, refetchInterval: 60000 });
export const Route = createFileRoute("/daily-closing")({
  head: () => ({ meta: [{ title: "ปิดยอดรายวัน — ตารางเทพ" }] }), component: DailyClosing,
});
const statuses = {
  matched: { label: "ตรง", icon: CheckCircle2, style: "bg-emerald-100 text-emerald-950 border-emerald-600" },
  mismatched: { label: "ไม่ตรง", icon: XCircle, style: "bg-red-100 text-red-950 border-red-600" },
  unreadable: { label: "อ่านค่าไม่ได้", icon: AlertTriangle, style: "bg-yellow-100 text-yellow-950 border-yellow-600" },
  pending: { label: "ยังไม่ส่งรูป", icon: Clock3, style: "bg-secondary text-muted-foreground border-border" },
};
function Badge({ status }: { status: keyof typeof statuses }) {
  const { label, icon: Icon, style } = statuses[status];
  return <span className={`inline-flex items-center gap-2 whitespace-nowrap rounded-lg border-2 px-3 py-2 font-semibold ${style}`}><Icon size={20} />{label}</span>;
}
function DailyClosing() {
  const [tab, setTab] = useState("");
  const [details, setDetails] = useState(false);
  const qc = useQueryClient();
  const report = useQuery(reportQuery(tab));
  const data = report.data;
  const primaryColumns = data?.headers.map((h, i) => ({ ...h, i })).filter((h) => ["U", "V", "AF"].includes(h.column ?? "")) ?? [];
  const movementColumns = data?.headers.map((h, i) => ({ ...h, i })).filter((h) => !["U", "V", "AF"].includes(h.column ?? "")) ?? [];
  const dashboard = useQuery({ queryKey: ["dashboard", data?.tab], queryFn: () => getDashboard({ data: { tab: data!.tab } }), enabled: !!data?.tabs.includes(data.tab), staleTime: 60000 });
  const refresh = () => { for (const key of ["daily-closing", "dashboard", "daySummary"]) void qc.invalidateQueries({ queryKey: [key] }); };
  return <main className="mx-auto w-full px-4 pb-16 pt-6 sm:px-6">
    <Nav />
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div><h1 className="font-display text-2xl font-semibold">ปิดยอดรายวัน</h1><p className="mt-2 text-sm text-muted-foreground">เทียบยอดคงเหลือจากรูปหน้าบัญชีกับยอดสุทธิของวันที่เลือก</p></div>
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="closing-day">วันที่ปิดยอด</label>
        <select id="closing-day" className="h-9 rounded-lg border border-input bg-card px-3" value={data?.tab ?? tab} onChange={(e) => setTab(e.target.value)}>
          {data && !data.tabs.includes(data.tab) && <option value={data.tab}>{data.tab} (ยังไม่มีชีต)</option>}
          {data?.tabs.map((t) => <option key={t}>{t}</option>)}
        </select>
        {data && dashboard.data && data.tabs.includes(data.tab) && <><CarryButton tab={data.tab} onDone={refresh} /><DepWdImport key={data.tab} accounts={dashboard.data.accounts} tabs={[data.tab]} today={data.tab} onDone={refresh} /></>}
        <Button variant="outline" onClick={refresh} disabled={report.isFetching} className="gap-2 disabled:bg-secondary disabled:text-muted-foreground"><RefreshCw size={16} />รีเฟรช</Button>
      </div>
    </header>
    <BotSetup />
    <p className="mb-3 text-sm text-muted-foreground">ส่งพร้อมกันไม่เกิน 10 รูปจากธนาคารเดียว ใส่คำบรรยาย “SCB” ครั้งเดียว หรือ “SCB ปิดยอด 02/11/69” สำหรับย้อนหลัง • รูปเดี่ยวต้องระบุธนาคารด้วย • หากบอทไม่ตอบครบ ให้ส่งรูปที่ขาดใหม่</p>
    <p className="mb-4 rounded-xl border border-border bg-card p-4 text-sm">ส่งรูปบัญชีละ 1 รูปในกลุ่มบอทตรวจยอด ถ่ายหลังรายการสุดท้ายของวัน • นับวันอัตโนมัติจากเวลาส่งรูปตามเวลาไทย รอบ 01:00–00:59 ของวันถัดไป • ส่งย้อนหลังให้ใส่คำบรรยาย “ปิดยอด {data?.tab || "02/11/69"}” • ระบบใช้รูปล่าสุดของแต่ละบัญชีในวันนั้น และตรวจใหม่เมื่อยอดในชีตเปลี่ยน</p>
    {report.isPending && <p role="status">กำลังโหลดตาราง…</p>}
    {(report.error || dashboard.error) && <p role="alert" className="mb-4 text-destructive">โหลดข้อมูลไม่สำเร็จ กรุณากดรีเฟรช</p>}
    {data && <>
      <div className="mb-4 flex flex-wrap gap-3">{(Object.keys(statuses) as (keyof typeof statuses)[]).map((status) => <div key={status} className="flex items-center gap-2"><Badge status={status} /><strong>{data.rows.filter((r) => r.status === status).length}</strong></div>)}</div>
      <p className="mb-3 text-sm text-muted-foreground">ส่วนต่าง = ยอดธนาคาร − ยอดสุทธิในชีต • ยอดตรงเมื่อส่วนต่าง 0.00 บาท • อัปเดตทุก 1 นาที</p>
      <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={details} onChange={(e) => setDetails(e.target.checked)} />แสดงรายละเอียดเงินเข้า–ออก ฝาก–ถอน และยอดยก</label>
      <div className="overflow-x-auto rounded-xl border border-border"><table className="w-full whitespace-nowrap text-sm"><thead className="bg-secondary"><tr>
        {primaryColumns.map((h) => <th key={h.column} className="px-3 py-3 text-left">{h.label || h.column}</th>)}
        <th className="px-3 py-3">ยอดธนาคาร</th><th className="px-3 py-3">ส่วนต่าง</th><th className="px-3 py-3">ผลตรวจ</th><th className="px-3 py-3">เวลาส่งรูป</th>
        {details && movementColumns.map((h) => <th key={h.column} className="px-3 py-3 text-left">{h.label || h.column}</th>)}
      </tr></thead><tbody>{data.rows.map((r) => <tr key={r.row} className="border-t border-border">
        {primaryColumns.map(({ i }) => <td key={i} className={`px-3 py-3 ${i < 2 ? bankClass(r.values[1] ?? "") : "text-right font-mono"}`}>{r.values[i] || "—"}</td>)}
        <td className="px-3 py-3 text-right font-mono">{r.evidence?.balance != null ? fmtBaht(r.evidence.balance) : "—"}</td>
        <td className={`px-3 py-3 text-right font-mono font-bold ${r.status === "mismatched" ? "bg-red-100 text-red-950" : ""}`}>{r.difference !== null ? fmtBaht(r.difference) : "—"}</td>
        <td className="px-3 py-3"><Badge status={r.status} /></td>
        <td className="px-3 py-3">{r.evidence ? new Date(r.evidence.sentAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" }) : "—"}</td>
        {details && movementColumns.map(({ i }) => <td key={i} className="px-3 py-3 text-right font-mono">{r.values[i] || "—"}</td>)}
      </tr>)}</tbody></table></div>
      {!data.rows.length && <p className="p-6 text-center">ยังไม่มีบัญชีสำหรับวันที่เลือก</p>}
      {!!data.unmatched.length && <section className="mt-6 rounded-xl border-2 border-yellow-600 bg-yellow-100 p-4 text-yellow-950"><h2 className="mb-2 font-semibold">🟡 รูปที่ยังเทียบยอดไม่ได้ ({data.unmatched.length})</h2><ul className="space-y-2">{data.unmatched.map((e) => <li key={`${e.chat}:${e.message}`}>ข้อความ {e.message} · {e.day || "ยังไม่ระบุวัน"} · {e.bank} {e.printed} · {e.state === "received" ? "กำลังอ่านรูป" : e.note || "ไม่พบบัญชีในตารางของวันนี้"}</li>)}</ul></section>}
    </>}
  </main>;
}

function BotSetup() {
  const [status, setStatus] = useState<BalanceBotSetup | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (connect = false) => {
    setBusy(true); setError("");
    try { setStatus(await (connect ? connectBalanceBot() : inspectBalanceBot())); }
    catch { setError("ตรวจบอทไม่สำเร็จ กรุณาตรวจ Token และการเชื่อมต่อ Worker"); }
    finally { setBusy(false); }
  };
  return <details className="mb-4 rounded-xl border border-border bg-card p-4 text-sm"><summary className="cursor-pointer">การเชื่อมต่อบอทตรวจยอด</summary>
    <Button variant="outline" className="mt-3" disabled={busy} onClick={() => run()}>ตรวจการเชื่อมต่อบอท</Button>
    {error && <p role="alert" className="mt-2 text-destructive">{error}</p>}
    {status && <div className="mt-3 space-y-2"><p>@{status.username} · {status.connected ? "เชื่อมต่อแล้ว" : "ยังไม่เชื่อมต่อ"}</p>
      <p>{status.testOnly ? "🧪 โหมดทดสอบ: อ่านรูปและตอบใน Telegram ไม่บันทึกหรือเทียบกับชีต" : "โหมดใช้งานจริง: บันทึกผลตรวจลงชีต"}</p>
      {status.groups.map((g) => <p key={g.id}>{g.title} · รหัสกลุ่ม <code>{g.id}</code></p>)}
      {!status.groups.length && <p>ยังไม่พบกลุ่ม กรุณาเพิ่มบอทแล้วส่ง /start@Helpmeanythingbot ในกลุ่ม</p>}
      {(!status.configuredChat || status.needsSecret) && <p>รอตั้งค่ารหัสกลุ่มและรหัสลับเชื่อมต่อบนเซิร์ฟเวอร์</p>}
      {!status.readsPhotos && <p>ยังไม่ยืนยันสิทธิ์รับรูปในกลุ่ม กรุณาตั้งค่าบอทให้รับข้อความกลุ่ม</p>}
      {!status.connected && status.configuredChat && !status.needsSecret && status.readsPhotos && <Button onClick={() => run(true)} disabled={busy}>เชื่อมบอทตรวจยอด</Button>}
    </div>}
  </details>;
}
