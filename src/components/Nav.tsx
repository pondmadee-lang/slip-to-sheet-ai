import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Lock, LayoutDashboard, Wallet, BarChart3, PenLine, Link2, Type, Check } from "lucide-react";
import winkLogo from "@/assets/wink-club-logo.png.asset.json";
import { lockSite } from "@/lib/gate.functions";
import labelRed from "@/assets/label-red.png.asset.json";
import { Button } from "@/components/ui/button";
import { useEffect, useState, type CSSProperties } from "react";

// all 5 nav plates use the same red banner label
const labels = [labelRed.url, labelRed.url, labelRed.url, labelRed.url, labelRed.url];

const items = [
  { to: "/", label: "หน้าหลัก", icon: LayoutDashboard },
  { to: "/accounts", label: "บัญชี", icon: Wallet },
  { to: "/monthly", label: "สรุปรายเดือน", icon: BarChart3 },
  { to: "/manual", label: "ลงรายการทั้งหมด", icon: PenLine },
  { to: "/mapping", label: "Slip Mapping", icon: Link2 },
] as const;

export function Nav() {
  const lock = useServerFn(lockSite);
  const router = useRouter();
  const out = async () => { await lock(); await router.invalidate(); await router.navigate({ to: "/unlock" }); };
  return (
    <header className="glass sticky top-2 z-30 mb-6 rounded-2xl border border-border shadow-[var(--glow)]">
      <div className="flex items-center gap-3 px-3 pt-3 sm:pb-3">
        <a href="https://docs.google.com/spreadsheets/d/1ZmPRwVJA_G_XgIYHXZkO86mWIrjcsTNc0v2nX60qAKI/edit" target="_blank" rel="noreferrer" aria-label="เปิด Google Sheet ตารางเทพ" className="shrink-0">
          <img src={winkLogo.url} alt="Wink Club" className="h-[46px] w-auto transition hover:scale-110" loading="eager" />
        </a>
        <div className="min-w-0 leading-tight">
          <div className="font-display text-[calc((19.5px+5pt+var(--font-shift,0pt))*var(--font-scale,1))] font-semibold">ตารางเทพ</div>
          <div className="text-[calc((11px+5pt+var(--font-shift,0pt))*var(--font-scale,1))] text-muted-foreground">ระบบบัญชีและสลิป</div>
        </div>
        <nav className="ml-4 hidden flex-1 flex-wrap gap-2 text-sm xl:flex">
          {items.map((i) => <NavLink key={i.to} {...i} />)}
        </nav>
        <FontSizeControl />
        <Button variant="outline" onClick={out} className="flex shrink-0 items-center gap-1 rounded-lg px-3 py-1.5 text-sm"><Lock size={14} />ล็อก</Button>
      </div>
      <nav className="flex gap-2 overflow-x-auto px-3 pb-3 pt-3 text-sm xl:hidden">
        {items.map((i) => <NavLink key={i.to} {...i} />)}
      </nav>
    </header>
  );
}

function NavLink({ to, label, icon: Icon }: (typeof items)[number]) {
  const i = items.findIndex((x) => x.to === to);
  return (
    <Link to={to} activeOptions={{ exact: true }} style={{ "--nav-plate-image": `url(${labels[i]})` } as CSSProperties} className="nav-plate flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-1.5 font-medium" activeProps={{ className: "nav-plate-on" }}>
      <Icon size={15} />{label}
    </Link>
  );
}

const FONT_SIZES = [
  { v: 0.9, label: "เล็กลง" },
  { v: 1, label: "ปกติ" },
  { v: 1.15, label: "ใหญ่ขึ้น" },
  { v: 1.3, label: "ใหญ่มาก" },
] as const;
const FONT_SCALE_KEY = "tt-font-scale";

/** User-controlled text size: scales every typography token, never spacing or layout. */
function FontSizeControl() {
  const [open, setOpen] = useState(false);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const s = parseFloat(localStorage.getItem(FONT_SCALE_KEY) ?? "1");
    if (s >= 0.8 && s <= 2) setScale(s);
  }, []);
  const apply = (v: number) => {
    setScale(v);
    document.documentElement.style.setProperty("--font-scale", String(v));
    localStorage.setItem(FONT_SCALE_KEY, String(v));
    setOpen(false);
  };
  return (
    <div className="relative ml-auto shrink-0">
      <Button variant="outline" aria-label="ปรับขนาดตัวอักษร" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm">
        <Type size={14} />Aa
      </Button>
      {open && (
        <>
          <button aria-hidden tabIndex={-1} className="fixed inset-0 z-30 cursor-default" onClick={() => setOpen(false)} />
          <div className="absolute right-0 top-full z-40 mt-2 w-44 rounded-xl border border-border bg-card p-1.5 shadow-xl">
            <p className="px-2 py-1 text-xs text-muted-foreground">ขนาดตัวอักษร</p>
            {FONT_SIZES.map((f) => (
              <button key={f.v} onClick={() => apply(f.v)} className={`flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-sm hover:bg-accent ${scale === f.v ? "text-primary" : ""}`}>
                <span className="font-semibold" style={{ fontSize: `calc((0.875rem + 5pt) * ${f.v})` }}>Aa</span>
                <span className="flex items-center gap-1">{f.label}{scale === f.v && <Check size={13} />}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
