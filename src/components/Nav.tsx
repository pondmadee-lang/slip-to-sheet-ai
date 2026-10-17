import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Lock, LayoutDashboard, Wallet, BarChart3, PenLine, Link2, BookOpenCheck } from "lucide-react";
import { lockSite } from "@/lib/gate.functions";
import l1 from "@/assets/label-1.png.asset.json";
import l2 from "@/assets/label-2.png.asset.json";
import l3 from "@/assets/label-3.png.asset.json";
import l4 from "@/assets/label-4.png.asset.json";
import l5 from "@/assets/label-5.webp.asset.json";

// blue, orange, purple, green, red
const labels = [l1.url, l2.url, l3.url, l4.url, l5.url];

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
        <div className="relative flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-primary-foreground shadow-[var(--glow)] ring-1 ring-border" style={{ background: "var(--gradient-gold)" }}><BookOpenCheck size={20} strokeWidth={2.25} /></div>
        <div className="min-w-0 leading-tight">
          <div className="font-display text-base font-semibold">ตารางเทพ</div>
          <div className="text-[11px] text-muted-foreground">ระบบบัญชีและสลิป</div>
        </div>
        <nav className="ml-4 hidden flex-1 gap-1 text-sm sm:flex">
          {items.map((i) => <NavLink key={i.to} {...i} />)}
        </nav>
        <button onClick={out} className="ml-auto flex items-center gap-1 rounded-lg border border-border px-3 py-1.5 text-sm text-muted-foreground hover:text-foreground"><Lock size={14} />ล็อก</button>
      </div>
      <nav className="flex gap-1 overflow-x-auto px-2 pb-2 pt-2 text-sm sm:hidden">
        {items.map((i) => <NavLink key={i.to} {...i} />)}
      </nav>
    </header>
  );
}

function NavLink({ to, label, icon: Icon }: (typeof items)[number]) {
  const i = items.findIndex((x) => x.to === to);
  return (
    <Link to={to} activeOptions={{ exact: true }} style={{ backgroundImage: `url(${labels[i]})` }} className="nav-plate flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-1.5 font-medium opacity-70 transition hover:opacity-100" activeProps={{ className: "nav-plate-on opacity-100" }}>
      <Icon size={15} />{label}
    </Link>
  );
}
