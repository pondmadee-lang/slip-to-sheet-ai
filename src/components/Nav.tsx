import { Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Lock } from "lucide-react";
import { lockSite } from "@/lib/gate.functions";

const items = [
  { to: "/", label: "หน้าหลัก" },
  { to: "/accounts", label: "บัญชี" },
  { to: "/monthly", label: "สรุปรายเดือน" },
  { to: "/manual", label: "บันทึกด้วยมือ" },
  { to: "/import", label: "ดึงฝาก/ถอน" },
  { to: "/mapping", label: "Slip Mapping" },
] as const;

export function Nav() {
  const lock = useServerFn(lockSite);
  const router = useRouter();
  const out = async () => { await lock(); await router.invalidate(); await router.navigate({ to: "/unlock" }); };
  return (
    <nav className="mb-6 flex flex-wrap gap-1 rounded-xl border border-border bg-card p-1 text-sm">
      {items.map((i) => (
        <Link key={i.to} to={i.to} activeOptions={{ exact: true }} className="rounded-lg px-3 py-1.5 text-muted-foreground hover:text-foreground" activeProps={{ className: "bg-primary text-primary-foreground hover:text-primary-foreground" }}>
          {i.label}
        </Link>
      ))}
      <button onClick={out} className="ml-auto flex items-center gap-1 rounded-lg px-3 py-1.5 text-muted-foreground hover:text-foreground"><Lock size={14} />ล็อก</button>
    </nav>
  );
}
