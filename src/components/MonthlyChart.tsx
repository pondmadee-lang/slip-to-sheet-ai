import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ReportDay } from "@/lib/monthly-report";

const fmt = (n: number) => n.toLocaleString("th-TH", { maximumFractionDigits: 0 });
const NAMES: Record<string, string> = { deposit: "ฝากรวม", withdraw: "ถอนรวม", profit: "ผลกำไร" };

/** Daily deposit / withdraw bars with the profit line; the table below holds the exact figures. */
export default function MonthlyChart({ rows }: { rows: ReportDay[] }) {
  const data = rows.map((r) => ({ day: r.day.slice(0, 2), deposit: r.deposit, withdraw: r.withdraw, profit: r.profit }));
  return (
    <div role="img" aria-label="กราฟฝาก ถอน และผลกำไรรายวัน" className="mt-5 h-64 w-full rounded-2xl border border-border bg-card/60 p-3">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} stackOffset="sign">
          <CartesianGrid stroke="rgb(255 255 255 / 0.07)" vertical={false} />
          <XAxis dataKey="day" tick={{ fill: "#9aa3b2", fontSize: 12 }} axisLine={false} tickLine={false} />
          <YAxis tick={{ fill: "#9aa3b2", fontSize: 12 }} axisLine={false} tickLine={false} tickFormatter={fmt} width={64} />
          <Tooltip
            cursor={{ fill: "rgb(255 255 255 / 0.05)" }}
            contentStyle={{ background: "rgb(18 20 28 / 0.92)", border: "1px solid rgb(255 255 255 / 0.14)", borderRadius: 14, color: "#eef1f6" }}
            labelFormatter={(d) => `วันที่ ${d}`}
            formatter={(v: number, k: string) => [`${fmt(v)} ฿`, NAMES[k] ?? k]}
          />
          <Bar dataKey="deposit" stackId="d" fill="#4fd6a0" radius={[6, 6, 0, 0]} maxBarSize={22} isAnimationActive />
          <Bar dataKey="withdraw" stackId="d" fill="#f58aa6" radius={[0, 0, 6, 6]} maxBarSize={22} isAnimationActive />
          <Line dataKey="profit" type="monotone" stroke="#7cb0ff" strokeWidth={2.5} dot={false} isAnimationActive />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
