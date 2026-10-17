import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Lock, LayoutDashboard, Wallet, BarChart3, PenLine, Link2 } from "lucide-react";
import winkLogo from "@/assets/wink-club-logo.png.asset.json";
import { lockSite } from "@/lib/gate.functions";
import labelRed from "@/assets/label-red.png.asset.json";
import { Button } from "@/components/ui/button";
import type { CSSProperties } from "react";

// all 5 nav plates use the same red banner label
const labels = [labelRed.url, labelRed.url, labelRed.url, labelRed.url, labelRed.url];

const items = [
  { to: "/", label: "หน้าหลัก", icon: LayoutDashboard },
  { to: "/accounts", label: "บัญชี", icon: Wallet },
  { to: "/monthly", label: "สรุปรายเดือน", icon: BarChart3 },
  { to: "/manual", label: "บันทึกด้วยมือ", icon: PenLine },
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
          <div className="font-display text-[calc(19.5px+5pt)] font-semibold">ตารางเทพ</div>
          <div className="text-[calc(11px+5pt)] text-muted-foreground">ระบบบัญชีและสลิป</div>
        </div>
        <nav className="ml-4 hidden flex-1 flex-wrap gap-2 text-sm xl:flex">
          {items.map((i) => <NavLink key={i.to} {...i} />)}
        </nav>
        <Button variant="outline" onClick={out} className="ml-auto flex shrink-0 items-center gap-1 rounded-lg px-3 py-1.5 text-sm"><Lock size={14} />ล็อก</Button>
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
