import { Link } from "@tanstack/react-router";

const items = [
  { to: "/", label: "หน้าหลัก" },
  { to: "/accounts", label: "บัญชี" },
  { to: "/monthly", label: "สรุปรายเดือน" },
  { to: "/formulas", label: "ตรวจสูตร" },
  { to: "/mapping", label: "Slip Mapping" },
] as const;

export function Nav() {
  return (
    <nav className="mb-6 flex flex-wrap gap-1 rounded-xl border border-border bg-card p-1 text-sm">
      {items.map((i) => (
        <Link key={i.to} to={i.to} activeOptions={{ exact: true }} className="rounded-lg px-3 py-1.5 text-muted-foreground hover:text-foreground" activeProps={{ className: "bg-primary text-primary-foreground hover:text-primary-foreground" }}>
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
