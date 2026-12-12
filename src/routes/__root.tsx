import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  redirect,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import { Toaster } from "@/components/ui/sonner";
import { Button } from "@/components/ui/button";
import { PageSticker } from "@/components/PageSticker";
import { isUnlocked } from "@/lib/gate.functions";
import { boPushNext } from "@/lib/bo-push-route";
import appCss from "../styles.css?url";

function NotFoundComponent() {
  return (
    <>
      <div className="lg-backdrop" aria-hidden="true" />
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="max-w-md text-center">
          <PageSticker name="shark" className="sticker-float mx-auto -rotate-6" />
          <h1 className="mt-2 font-display text-7xl font-bold fx-laser" data-text="404">404</h1>
          <h2 className="mt-3 text-xl font-semibold text-foreground">ไม่พบหน้านี้</h2>
          <p className="mt-2 text-sm text-muted-foreground">หน้าที่ค้นหาไม่มีอยู่ หรือถูกย้ายไปแล้ว</p>
          <div className="mt-6"><Button asChild size="lg"><Link to="/">กลับหน้าหลัก</Link></Button></div>
        </div>
      </div>
    </>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <>
      <div className="lg-backdrop" aria-hidden="true" />
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="max-w-md text-center">
          <PageSticker name="cat" className="sticker-float mx-auto rotate-6" />
          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-foreground">หน้านี้โหลดไม่สำเร็จ</h1>
          <p className="mt-2 text-sm text-muted-foreground">เกิดข้อผิดพลาดฝั่งระบบ ลองโหลดใหม่ หรือกลับไปหน้าหลัก ข้อมูลในชีตไม่ได้รับผลกระทบ</p>
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            <Button size="lg" onClick={() => { router.invalidate(); reset(); }}>ลองอีกครั้ง</Button>
            <Button asChild size="lg" variant="outline"><a href="/">กลับหน้าหลัก</a></Button>
          </div>
        </div>
      </div>
    </>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: async ({ location }) => {
    if (location.pathname === "/unlock") return;
    const { unlocked } = await isUnlocked();
    if (!unlocked) {
      const next = boPushNext(location.pathname, location.searchStr);
      throw next ? redirect({ to: "/unlock", search: { next } }) : redirect({ to: "/unlock" });
    }
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Geist:wght@300;400;500;600;700&family=Noto+Sans+Thai:wght@400;500;600;700&display=swap" },
      { rel: "icon", type: "image/png", href: "/favicon.png" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="th" className="dark">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  // Restore the saved text-size choice on every page, before Nav mounts.
  useEffect(() => {
    const s = parseFloat(localStorage.getItem("tt-font-scale") ?? "1");
    if (s >= 0.8 && s <= 2) document.documentElement.style.setProperty("--font-scale", String(s));
  }, []);
  // Pause decorative animations while the tab is hidden.
  useEffect(() => {
    const sync = () => document.body.classList.toggle("tab-hidden", document.hidden);
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <div className="lg-backdrop" aria-hidden="true" />
      <Outlet />
      <Toaster position="top-center" />
    </QueryClientProvider>
  );
}
