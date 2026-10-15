import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { queryOptions, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { z } from "zod";
import { Download } from "lucide-react";
import { getMonthly } from "@/lib/admin.functions";
import { fmtBaht } from "@/lib/ledger";
import { Nav } from "@/components/Nav";

const monthQuery = (month: string) => queryOptions({ queryKey: ["monthly", month], queryFn: () => getMonthly({ data: { month } }), staleTime: 60_000, retry: false });
const MONTHS = ["", "ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const label = (mm: string) => `${MONTHS[Number(mm.slice(0, 2))] ?? mm} ${mm.slice(2)}`;

export const Route = createFileRoute("/monthly")({
  validateSearch: z.object({ m: z.string().regex(/^\d{4}$/).optional() }),
  loaderDeps: ({ search }) => ({ m: search.m ?? "" }),
  loader: ({ context, deps }) => context.queryClient.ensureQueryData(monthQuery(deps.m)),
  head: () => ({
    meta: [
      { title: "สรุปรายเดือน — ตารางเทพ" },
      { name: "description", content: "สรุปยอดรายเดือนแยกรายบัญชี แยกประเภทรายการ และรายวัน จากแท็บประจำวันในตารางเทพ" },
      { property: "og:title", content: "สรุปรายเดือน — ตารางเทพ" },
      { property: "og:description", content: "ยอดรายบัญชี แยกประเภท และรายวันของทั้งเดือน" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: MonthlyPage,
});

function MonthlyPage() {
  const { m } = Route.useSearch();
  const { data } = useSuspenseQuery(monthQuery(m ?? ""));
  const navigate = useNavigate({ from: "/monthly" });
  const [tab, setTab] = useState<"acc" | "day">("acc");
  const max = Math.max(1, ...data.days.map((d) => d.received + d.moved + d.withdrawn));

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
      <Nav />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">สรุปรายเดือน</h1>
          <p className="mt-1 text-sm text-muted-foreground">รวม {data.days.length} วัน · นับเฉพาะรายการสถานะ "สำเร็จ"</p>
        </div>
        <div className="flex gap-2">
        <button onClick={() => exportXlsx(data)} className="flex h-10 items-center gap-1 rounded-lg border border-border bg-card px-3 text-sm hover:bg-accent"><Download size={14} />ดาวน์โหลด Excel</button>
        <select value={data.month} onChange={(e) => navigate({ search: { m: e.target.value } })} className="h-10 rounded-lg border border-input bg-card px-3 text-sm">
          {data.months.map((mm) => <option key={mm} value={mm}>{label(mm)}</option>)}
        </select>
        </div>
      </div>

      <section className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="รับเงิน" value={data.types.received} />
        <Stat label="ย้ายเงิน" value={data.types.moved} />
        <Stat label="กดเงิน" value={data.types.withdrawn} />
        <Stat label="ค่าธรรมเนียม" value={data.types.fee} />
        <Stat label="ฝาก" value={data.types.deposit} />
        <Stat label="ถอน" value={data.types.withdraw} />
      </section>

      <div className="mb-3 flex gap-1 rounded-lg bg-secondary p-1 text-sm sm:w-80">
        {([["acc", "รายบัญชี"], ["day", "รายวัน"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`flex-1 rounded-md py-1.5 ${tab === k ? "bg-primary text-primary-foreground" : ""}`}>{l}</button>
        ))}
      </div>

      <section className="overflow-x-auto rounded-2xl border border-border bg-card p-4">
        {tab === "acc" ? (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2">บัญชี</th><th className="text-right">รับเงิน</th><th className="text-right">ย้ายเงิน</th><th className="text-right">กดเงิน</th><th className="text-right">ค่าธรรมเนียม</th><th className="text-right">ฝาก</th><th className="text-right">ถอน</th><th className="text-right">สุทธิ</th><th className="text-right">รายการ</th></tr></thead>
            <tbody className="font-mono">
              {data.accounts.map((a) => (
                <tr key={a.name} className="border-t border-border">
                  <td className="py-2 font-sans">{a.name}</td>
                  <td className="text-right">{fmtBaht(a.received)}</td><td className="text-right">{fmtBaht(a.moved)}</td><td className="text-right">{fmtBaht(a.withdrawn)}</td><td className="text-right">{fmtBaht(a.fee)}</td><td className="text-right">{fmtBaht(a.deposit)}</td><td className="text-right">{fmtBaht(a.withdraw)}</td>
                  <td className={`text-right ${a.net < 0 ? "text-destructive" : "text-success"}`}>{fmtBaht(a.net)}</td><td className="text-right text-muted-foreground">{a.count}</td>
                </tr>
              ))}
              {!data.accounts.length && <tr><td colSpan={9} className="py-10 text-center font-sans text-muted-foreground">ไม่มีรายการในเดือนนี้</td></tr>}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-2">วัน</th><th className="w-1/3" /><th className="text-right">รับเงิน</th><th className="text-right">ย้ายเงิน</th><th className="text-right">กดเงิน</th><th className="text-right">ค่าธรรมเนียม</th><th className="text-right">ฝาก</th><th className="text-right">ถอน</th><th className="text-right">รายการ</th></tr></thead>
            <tbody className="font-mono">
              {data.days.map((d) => (
                <tr key={d.day} className="border-t border-border">
                  <td className="py-2">{d.day.replace(/\//g, "").slice(0, 2)}/{d.day.replace(/\//g, "").slice(2, 4)}</td>
                  <td className="pr-3"><div className="flex h-3 overflow-hidden rounded-full bg-secondary">
                    <div className="bg-success" style={{ width: `${(d.received / max) * 100}%` }} />
                    <div className="bg-primary" style={{ width: `${(d.moved / max) * 100}%` }} />
                    <div className="bg-destructive" style={{ width: `${(d.withdrawn / max) * 100}%` }} />
                  </div></td>
                  <td className="text-right">{fmtBaht(d.received)}</td><td className="text-right">{fmtBaht(d.moved)}</td><td className="text-right">{fmtBaht(d.withdrawn)}</td><td className="text-right">{fmtBaht(d.fee)}</td><td className="text-right">{fmtBaht(d.deposit)}</td><td className="text-right">{fmtBaht(d.withdraw)}</td><td className="text-right text-muted-foreground">{d.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {tab === "day" && <p className="mt-2 flex gap-4 text-xs text-muted-foreground"><span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-success" />รับเงิน</span><span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-primary" />ย้ายเงิน</span><span className="flex items-center gap-1"><i className="h-2 w-2 rounded-full bg-destructive" />กดเงิน</span></p>}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return <div className="rounded-2xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{label}</p><p className="mt-1 font-mono text-xl">{fmtBaht(value)} <span className="text-sm">฿</span></p></div>;
}

type Monthly = Awaited<ReturnType<typeof getMonthly>>;
async function exportXlsx(d: Monthly) {
  const X = await import("xlsx");
  const wb = X.utils.book_new();
  const acc = X.utils.aoa_to_sheet([["บัญชี", "รับเงิน", "ย้ายเงิน", "กดเงิน", "ค่าธรรมเนียม", "ฝาก", "ถอน", "สุทธิ", "จำนวนรายการ"], ...d.accounts.map((a) => [a.name, a.received, a.moved, a.withdrawn, a.fee, a.deposit, a.withdraw, a.net, a.count])]);
  const days = X.utils.aoa_to_sheet([["วัน", "รับเงิน", "ย้ายเงิน", "กดเงิน", "ค่าธรรมเนียม", "ฝาก", "ถอน", "จำนวนรายการ"], ...d.days.map((x) => [x.day.replace(/\//g, "").replace(/^(\d\d)(\d\d)(\d\d)$/, "$1/$2/$3"), x.received, x.moved, x.withdrawn, x.fee, x.deposit, x.withdraw, x.count])]);
  const types = X.utils.aoa_to_sheet([["ประเภท", "ยอดรวม"], ["รับเงิน", d.types.received], ["ย้ายเงิน", d.types.moved], ["กดเงิน", d.types.withdrawn], ["ค่าธรรมเนียม", d.types.fee], ["ฝาก", d.types.deposit], ["ถอน", d.types.withdraw]]);
  acc["!cols"] = [{ wch: 36 }, ...Array(6).fill({ wch: 14 })];
  X.utils.book_append_sheet(wb, acc, "รายบัญชี");
  X.utils.book_append_sheet(wb, types, "แยกประเภท");
  X.utils.book_append_sheet(wb, days, "รายวัน");
  X.writeFile(wb, `สรุป-${d.month}.xlsx`);
}
