import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { Loader2, Lock } from "lucide-react";
import { unlockSite } from "@/lib/gate.functions";
import { unlockSearch } from "@/lib/bo-push-route";
import { LedgerWordmark, PageSticker } from "@/components/PageSticker";
import { GlassInput } from "@/components/liquid-glass/glass-input";
import { Button } from "@/components/ui/button";

export const Route = createFileRoute("/unlock")({
  validateSearch: (search: Record<string, unknown>) => unlockSearch(search),
  head: () => ({
    meta: [
      { title: "เข้าสู่ระบบ — ตารางเทพ" },
      { name: "description", content: "ใส่รหัสผ่านเพื่อเข้าใช้งานตารางเทพ" },
      { property: "og:title", content: "เข้าสู่ระบบ — ตารางเทพ" },
      { property: "og:description", content: "ใส่รหัสผ่านเพื่อเข้าใช้งานตารางเทพ" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Unlock,
});

function Unlock() {
  const router = useRouter();
  const { next } = Route.useSearch();
  const unlock = useServerFn(unlockSite);
  const [error, setError] = useState(false);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true); setError(false); setFailed(false);
    const password = String(new FormData(e.currentTarget).get("password") ?? "");
    try {
      const r = await unlock({ data: { password } });
      if (r.ok) {
        await router.invalidate();
        if (next) window.location.assign(next);
        else await router.navigate({ to: "/" });
      }
      else setError(true);
    } catch { setFailed(true); }
    finally { setBusy(false); }
  };
  return (
    <div className="login-theme grid min-h-screen place-items-center px-4">
      <div className="w-full max-w-sm py-8">
      <div className="mb-2 flex items-start justify-between px-3"><PageSticker name="shark" className="-rotate-12" /><PageSticker name="sheikh" className="rotate-12" /></div>
      <form onSubmit={submit} className="relative w-full rounded-3xl border border-border bg-card p-6 text-center">
        <Lock className="mx-auto mb-3 text-primary-soft" />
        <div className="flex justify-center"><LedgerWordmark /></div>
        <p className="mb-4 mt-1 text-sm text-muted-foreground">รหัสอะไร ไปถามคนหล่อ ๆเอานะ</p>
        <GlassInput name="password" type="password" autoFocus autoComplete="current-password" aria-label="รหัสผ่าน" size="lg" shake={error} className="w-full" inputClassName="text-center" />
        {error && <p className="mt-2 text-sm text-destructive">รหัสผ่านไม่ถูกต้อง</p>}
        {failed && <p role="alert" className="mt-2 text-sm text-destructive">เชื่อมต่อเซิร์ฟเวอร์ไม่สำเร็จ กรุณาลองใหม่</p>}
        <Button type="submit" size="lg" disabled={busy} className="mt-4 w-full">{busy && <Loader2 size={16} className="animate-spin" />}เข้าใช้งาน</Button>
      </form>
      </div>
    </div>
  );
}
