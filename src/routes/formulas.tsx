import { createFileRoute } from "@tanstack/react-router";
import { queryOptions, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, Loader2, RefreshCw, Wrench } from "lucide-react";
import { fixFormulas, scanFormulas } from "@/lib/admin.functions";
import type { FormulaIssue } from "@/lib/formulas";
import { Nav } from "@/components/Nav";

const scanQuery = queryOptions({ queryKey: ["formulas"], queryFn: () => scanFormulas(), staleTime: 60_000, retry: false });

export const Route = createFileRoute("/formulas")({
  head: () => ({
    meta: [
      { title: "ตรวจสูตร — ตารางเทพ" },
      { name: "description", content: "หาช่องที่สูตรขึ้น error ในแท็บต้นฉบับและแท็บรายวัน พร้อมซ่อมจากหน้าเว็บ" },
      { property: "og:title", content: "ตรวจสูตร — ตารางเทพ" },
      { property: "og:description", content: "ค้นหาและซ่อมสูตรที่ผิดในตารางเทพ" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  loader: ({ context }) => context.queryClient.ensureQueryData(scanQuery),
  component: FormulasPage,
});

function FormulasPage() {
  const { data } = useSuspenseQuery(scanQuery);
  const qc = useQueryClient();
  const fix = useServerFn(fixFormulas);
  const [busy, setBusy] = useState<string | null>(null);
  const fixable = data.issues.filter((i) => i.suggestion || i.blockers.length);

  const apply = async (items: FormulaIssue[], key: string) => {
    const clears = items.flatMap((i) => i.blockers.map((cell) => ({ tab: i.tab, cell })));
    const fixes = items.filter((i) => i.suggestion).map((i) => ({ tab: i.tab, cell: i.cell, formula: i.suggestion! }));
    const msg = items.length === 1 && fixes.length
      ? `ใส่สูตรนี้ที่ ${items[0]!.tab}!${items[0]!.cell}?\n\n${items[0]!.suggestion}`
      : `ซ่อม ${items.length} จุด${clears.length ? ` (ล้างค่าที่พิมพ์ทับ ${clears.length} ช่อง ให้สูตรคำนวณแทน)` : ""}?`;
    if (!window.confirm(msg)) return;
    setBusy(key);
    try {
      const r = await fix({ data: { fixes, clears } });
      toast.success(`ซ่อมแล้ว ${r.fixed} ช่อง`);
      await qc.invalidateQueries({ queryKey: ["formulas"] });
    } catch (e: any) { toast.error(e.message); } finally { setBusy(null); }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 pb-16 pt-6 sm:px-6">
      <Nav />
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold">ตรวจสูตร</h1>
          <p className="mt-1 text-sm text-muted-foreground">ตรวจ {data.tabs.length} แท็บ: {data.tabs.join(", ")}</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => qc.invalidateQueries({ queryKey: ["formulas"] })} className="flex h-10 items-center gap-1 rounded-xl border border-border bg-card px-3 text-sm"><RefreshCw size={14} />ตรวจใหม่</button>
          {fixable.length > 1 && <button onClick={() => apply(fixable, "all")} disabled={!!busy} className="flex h-10 items-center gap-1 rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-50">{busy === "all" ? <Loader2 size={14} className="animate-spin" /> : <Wrench size={14} />}ซ่อมทั้งหมด ({fixable.length})</button>}
        </div>
      </div>

      {data.issues.length === 0 ? (
        <div className="rounded-2xl border border-border bg-card p-10 text-center"><CheckCircle2 className="mx-auto mb-2 text-success" /><p>ไม่พบช่องที่สูตรขึ้น error</p></div>
      ) : (
        <ul className="space-y-2">
          {data.issues.map((i) => {
            const key = `${i.tab}!${i.cell}`;
            return (
              <li key={key} className="rounded-2xl border border-border bg-card p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-mono text-sm"><span className="text-primary">{i.tab}</span>!{i.cell} <span className="ml-2 rounded bg-destructive/15 px-1.5 text-xs text-destructive">{i.error}</span></p>
                  {i.suggestion || i.blockers.length ? (
                    <button onClick={() => apply([i], key)} disabled={!!busy} className="flex h-8 items-center gap-1 rounded-lg bg-primary px-3 text-xs font-medium text-primary-foreground disabled:opacity-50">{busy === key ? <Loader2 size={12} className="animate-spin" /> : <Wrench size={12} />}ซ่อม</button>
                  ) : <span className="text-xs text-muted-foreground">ไม่มีสูตรตัวอย่างให้เทียบ ต้องแก้เอง</span>}
                </div>
                <p className="mt-2 break-all font-mono text-xs text-muted-foreground">ตอนนี้: {i.formula}</p>
                {i.suggestion && <p className="mt-1 break-all font-mono text-xs text-success">ควรเป็น ({i.source}): {i.suggestion}</p>}
                {i.blockers.length > 0 && <p className="mt-1 text-xs text-primary">มีค่าที่พิมพ์ทับในพื้นที่ของสูตร {i.blockers.length} ช่อง ({i.blockers.slice(0, 4).join(", ")}{i.blockers.length > 4 ? "…" : ""}) — กดซ่อมเพื่อล้างค่าเหล่านี้ ให้สูตรคำนวณแทน</p>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
