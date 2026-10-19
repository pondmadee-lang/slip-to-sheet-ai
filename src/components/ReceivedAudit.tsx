import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ClipboardCheck, Download, Loader2 } from "lucide-react";
import { Button } from "./ui/button";
import { getReceivedAudit } from "@/lib/received-audit.functions";
import { tabISO } from "@/lib/daily-comparison";
import { amtTone, fmtBaht } from "@/lib/ledger";

export function ReceivedAudit({ tabs, current }: { tabs: string[]; current: string }) {
  const dates = tabs.map(tabISO).filter(Boolean).sort();
  const [from, setFrom] = useState(dates[0] ?? tabISO(current));
  const [to, setTo] = useState(tabISO(current));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<Awaited<ReturnType<typeof getReceivedAudit>> | null>(null);
  const run = useServerFn(getReceivedAudit);
  const scan = async () => {
    setBusy(true); setError(""); setReport(null);
    try { setReport(await run({ data: { from, to } })); }
    catch (e) { setError(e instanceof Error ? e.message : "ตรวจรายงานไม่สำเร็จ"); }
    finally { setBusy(false); }
  };
  const download = async () => {
    if (!report) return;
    const X = await import("xlsx");
    const ws = X.utils.aoa_to_sheet([["วัน", "ตำแหน่ง", "เวลา", "บัญชี", "ยอดรายการ / ผลต่าง", "สาเหตุ"], ...report.findings.map((r) => [r.tab, `${r.kind === "account" ? "X" : "แถว "}${r.row}`, r.time, r.account, r.amount, r.reasons.join("; ")])]);
    ws["!cols"] = [{ wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 45 }, { wch: 22 }, { wch: 80 }];
    const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, "ตรวจรับเงิน");
    X.writeFile(wb, `ตรวจรับเงิน-${report.from}-${report.to}.xlsx`);
  };
  return <section className="my-6 border-y border-border py-5">
    <h2 className="mb-3 flex items-center gap-2 font-display text-lg font-semibold"><ClipboardCheck className="text-primary-soft" size={20} />ตรวจรับเงินย้อนหลัง</h2>
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-0 text-sm text-muted-foreground">ตั้งแต่วันที่<input aria-label="ตรวจรับเงินตั้งแต่วันที่" type="date" value={from} disabled={busy} onChange={(e) => setFrom(e.target.value)} className="mt-1 block max-w-full rounded-md border border-input bg-card px-3 py-2 text-foreground" /></label>
      <label className="min-w-0 text-sm text-muted-foreground">ถึงวันที่<input aria-label="ตรวจรับเงินถึงวันที่" type="date" value={to} disabled={busy} onChange={(e) => setTo(e.target.value)} className="mt-1 block max-w-full rounded-md border border-input bg-card px-3 py-2 text-foreground" /></label>
      <Button variant="outline" disabled={busy || !from || !to || from > to} onClick={scan}>{busy ? <Loader2 size={16} className="animate-spin" /> : <ClipboardCheck size={16} />}ตรวจรับเงิน</Button>
      {report && <Button variant="outline" onClick={download}><Download size={16} />Excel</Button>}
    </div>
    {from > to && <p className="mt-3 text-sm text-destructive">วันเริ่มต้องไม่เกินวันสิ้นสุด</p>}
    {busy && <p role="status" className="mt-3 text-sm text-muted-foreground">กำลังตรวจชีตย้อนหลัง…</p>}
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    {report && <div className="mt-4">
      <p role="status" className="mb-3 text-sm text-muted-foreground">ตรวจ {report.days} วัน · พบ {report.findings.filter((r) => r.kind === "transaction").length} รายการไม่เข้าเงื่อนไขรับเงิน · {report.findings.filter((r) => r.kind === "account").length} ยอดบัญชีควรตรวจ · {new Date(report.checkedAt).toLocaleString("th-TH", { timeZone: "Asia/Bangkok" })}</p>
      {!report.days ? <p className="text-sm text-muted-foreground">ไม่มีชีตรายวันในช่วงที่เลือก</p> : !report.findings.length ? <p className="text-sm text-success">ไม่พบรายการรับเงินที่ตกจากยอดบัญชีในช่วงนี้</p> : <div className="max-h-[36rem] overflow-auto border border-border"><table className="w-full min-w-[850px] text-sm"><thead className="sticky top-0 bg-card text-left text-muted-foreground"><tr><th className="p-3">วัน / ตำแหน่ง</th><th className="p-3">เวลา</th><th className="p-3">บัญชี</th><th className="p-3 text-right">ยอดรายการ / ผลต่าง</th><th className="p-3">สาเหตุ</th><th className="p-3">ชีต</th></tr></thead><tbody>{report.findings.map((r) => <tr key={`${r.tab}-${r.kind}-${r.row}`} className="border-t border-border"><td className="whitespace-nowrap p-3 font-mono">{r.tab}<span className="block text-muted-foreground">{r.kind === "account" ? "X" : "แถว "}{r.row}</span></td><td className="p-3 font-mono">{r.time || "—"}</td><td className="whitespace-nowrap p-3">{r.account || "ไม่ระบุ"}</td><td className={`whitespace-nowrap p-3 text-right font-mono ${amtTone(r.amount)}`}>{fmtBaht(r.amount)}</td><td className="min-w-72 p-3">{r.reasons.map((reason) => <p key={reason}>{reason}</p>)}</td><td className="p-3"><a className="text-primary-soft underline" target="_blank" rel="noopener noreferrer" href={`https://docs.google.com/spreadsheets/d/1ZmPRwVJA_G_XgIYHXZkO86mWIrjcsTNc0v2nX60qAKI/edit#range=${encodeURIComponent(`'${r.tab}'!${r.kind === "account" ? "X" : "I"}${r.row}`)}`}>เปิดชีต</a></td></tr>)}</tbody></table></div>}
    </div>}
  </section>;
}