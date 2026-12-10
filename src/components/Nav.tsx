import { useRouter, useRouterState } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Check } from "lucide-react";
import winkLogo from "@/assets/wing-club-logo-pink.png";
import { lockSite } from "@/lib/gate.functions";
import { Button } from "@/components/ui/button";
import { GlassTabs } from "@/components/liquid-glass/glass-tabs";
import { useEffect, useState } from "react";


const items = [
  { value: "/", label: "หน้าหลัก" },
  { value: "/accounts", label: "บัญชี" },
  { value: "/monitor-bank", label: "Monitor Bank" },
  { value: "/monthly", label: "สรุปรายเดือน" },
  { value: "/manual", label: "ลงรายการทั้งหมด" },
  { value: "/mapping", label: "Slip Mapping" },
] as const;
type NavPath = (typeof items)[number]["value"];

export function Nav() {
  const lock = useServerFn(lockSite);
  const router = useRouter();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const current = items.find((i) => i.value === pathname)?.value ?? null;
  const out = async () => { await lock(); await router.invalidate(); await router.navigate({ to: "/unlock" }); };
  return (
    <header className="glass sticky top-2 z-30 mb-6 rounded-[28px] border border-border shadow-[var(--glow)]">
      <div className="brand-row flex min-w-0 items-center gap-2 px-3 py-1.5">
        <a href="https://docs.google.com/spreadsheets/d/1ZmPRwVJA_G_XgIYHXZkO86mWIrjcsTNc0v2nX60qAKI/edit" target="_blank" rel="noreferrer" aria-label="เปิด Google Sheet ตารางเทพ" className="shrink-0">
          <img src={winkLogo} alt="Wink Club" className="brand-logo h-[88px] w-auto transition hover:scale-105" loading="eager" />
        </a>
        <nav aria-label="เมนูหลัก" className="flex min-w-0 flex-1 px-1">
          <GlassTabs<NavPath> aria-label="เมนูหลัก" size="lg" options={items} value={current} onValueChange={(to) => void router.navigate({ to })} className="nav-tabs w-full" highlightClassName="bg-white/15" />
        </nav>
        <FontSizeControl />
        <Button variant="outline" onClick={out} aria-label="ล็อกเว็บ" className="shrink-0">ล็อก</Button>
      </div>
    </header>
  );
}

const FONT_SIZES = [
  { v: 0.9, label: "เล็กลง" },
  { v: 1, label: "ปกติ" },
  { v: 1.15, label: "ใหญ่ขึ้น" },
  { v: 1.3, label: "ใหญ่มาก" },
] as const;
const FONT_SCALE_KEY = "tt-font-scale";
const FONT_SHIFT_KEY = "tt-font-shift";
const FONT_SHIFT_STEP = 2; // pt per press
const FONT_SHIFT_MIN = -10;
const FONT_SHIFT_MAX = 10;

/** User-controlled text size: scales every typography token, never spacing or layout. */
function FontSizeControl() {
  const [open, setOpen] = useState(false);
  const [scale, setScale] = useState(1);
  const [shift, setShift] = useState(0);
  useEffect(() => {
    const s = parseFloat(localStorage.getItem(FONT_SCALE_KEY) ?? "1");
    const p = parseFloat(localStorage.getItem(FONT_SHIFT_KEY) ?? "0");
    const nextScale = s >= 0.8 && s <= 2 ? s : 1;
    const nextShift = Number.isFinite(p) && p >= FONT_SHIFT_MIN && p <= FONT_SHIFT_MAX ? Math.round(p) : 0;
    setScale(nextScale);
    setShift(nextShift);
    document.documentElement.style.setProperty("--font-scale", String(nextScale));
    document.documentElement.style.setProperty("--font-shift", `${nextShift}pt`);
  }, []);
  const apply = (v: number) => {
    setScale(v);
    document.documentElement.style.setProperty("--font-scale", String(v));
    localStorage.setItem(FONT_SCALE_KEY, String(v));
    setOpen(false);
  };
  const applyShift = (v: number) => {
    const next = Math.max(FONT_SHIFT_MIN, Math.min(FONT_SHIFT_MAX, Math.round(v)));
    setShift(next);
    document.documentElement.style.setProperty("--font-shift", `${next}pt`);
    localStorage.setItem(FONT_SHIFT_KEY, String(next));
  };
  return (
    <div className="relative ml-auto shrink-0">
      <Button variant="outline" size="icon" aria-label="ปรับขนาดตัวอักษร" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        Aa
      </Button>
      {open && (
        <>
          <button aria-hidden tabIndex={-1} className="fixed inset-0 z-30 cursor-default" onClick={() => setOpen(false)} />
          <div className="glass absolute right-0 top-full z-40 mt-2 w-56 rounded-3xl border border-border p-1.5 shadow-xl">
            <p className="px-2 py-1 text-xs text-muted-foreground">ขนาดตัวอักษร</p>
            {FONT_SIZES.map((f) => (
              <button key={f.v} onClick={() => apply(f.v)} className={`flex w-full items-center justify-between rounded-2xl px-2.5 py-1.5 text-sm hover:bg-white/10 ${scale === f.v ? "text-primary-soft" : ""}`}>
                <span className="font-semibold" style={{ fontSize: `calc((0.875rem + 5pt + ${shift}pt) * ${f.v})` }}>Aa</span>
                <span className="flex items-center gap-1">{f.label}{scale === f.v && <Check size={13} />}</span>
              </button>
            ))}
            <div className="mt-1.5 border-t border-border pt-1.5">
              <p className="px-2 pb-1 text-xs text-muted-foreground">เพิ่ม/ลดทีละ {FONT_SHIFT_STEP} pt</p>
              <div className="flex items-center gap-2 px-1">
                <Button variant="outline" size="sm" onClick={() => applyShift(shift - FONT_SHIFT_STEP)} className="flex-1 px-1">-{FONT_SHIFT_STEP} pt</Button>
                <span className="w-14 shrink-0 text-center font-mono text-xs">{shift > 0 ? `+${shift}` : shift} pt</span>
                <Button variant="outline" size="sm" onClick={() => applyShift(shift + FONT_SHIFT_STEP)} className="flex-1 px-1">+{FONT_SHIFT_STEP} pt</Button>
              </div>
              {shift !== 0 && (
                <button onClick={() => applyShift(0)} className="mt-1 w-full rounded-2xl px-2 py-1 text-xs text-muted-foreground hover:bg-white/10">กลับเป็น 0 pt</button>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
