import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";
import { pushDirectImport } from "@/lib/admin.functions";
import { WINGCLUB_ORIGIN } from "@/lib/bo-push-route";
import type { PushLevel } from "@/lib/bo-push";

const accepted = new Set<string>();

export const Route = createFileRoute("/bo-push")({
  validateSearch: (search: Record<string, unknown>) => {
    const kindValue = search["kind"];
    const nonceValue = search["nonce"];
    const kind = kindValue === "deposit" || kindValue === "withdraw" ? kindValue : undefined;
    const nonce =
      typeof nonceValue === "string" && /^[A-Za-z0-9_-]{12,80}$/.test(nonceValue)
        ? nonceValue
        : undefined;
    if (!kind || !nonce) throw new Error("ลิงก์บันทึกไม่ถูกต้อง เปิดจากบุ๊กมาร์กอีกครั้ง");
    return { kind, nonce };
  },
  head: () => ({
    meta: [
      { title: "บันทึกจากเว็บหลังบ้าน — ตารางเทพ" },
      {
        name: "description",
        content: "รับยอดฝากหรือถอนจากบุ๊กมาร์กเว็บหลังบ้านแล้วบันทึกลงแท็บวันนั้น",
      },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: BoPushPage,
});

function BoPushPage() {
  const { kind, nonce } = Route.useSearch();
  const push = useServerFn(pushDirectImport);
  const [title, setTitle] = useState("รอข้อมูลจาก WingClub");
  const [message, setMessage] = useState(
    "กำลังเชื่อมกับหน้าที่กดบุ๊กมาร์ก ถ้ายังไม่เข้าสู่ระบบ หน้านี้จะถามรหัสก่อน",
  );
  const [level, setLevel] = useState<PushLevel | "wait">("wait");

  useEffect(() => {
    if (window.location.hash)
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
    if (!window.opener) {
      setLevel("error");
      setTitle("เปิดจากบุ๊กมาร์ก");
      setMessage("หน้านี้ใช้กับปุ่ม ฝาก หรือ ถอน บนหน้ารายการของเว็บหลังบ้าน ไม่ได้เปิดตรง ๆ");
      return;
    }
    let stopped = false;
    const hello = () => {
      if (stopped || accepted.has(nonce)) return;
      window.opener?.postMessage({ v: 1, type: "bo-ready", nonce }, WINGCLUB_ORIGIN);
    };
    const onMessage = (event: MessageEvent) => {
      if (stopped || event.origin !== WINGCLUB_ORIGIN || event.source !== window.opener) return;
      const data = event.data as {
        v?: number;
        type?: string;
        nonce?: string;
        kind?: string;
        payload?: unknown;
      };
      if (data?.v !== 1 || data.type !== "bo-import" || data.nonce !== nonce || data.kind !== kind)
        return;
      if (accepted.has(nonce)) return;
      accepted.add(nonce);
      stopped = true;
      window.clearInterval(timer);
      setLevel("wait");
      setTitle(kind === "deposit" ? "กำลังบันทึกฝาก" : "กำลังบันทึกถอน");
      setMessage("กำลังจับคู่บัญชีและเขียนลงแท็บของวันนั้น");
      void push({ data: { kind, payload: data.payload } })
        .then((result) => {
          window.opener?.postMessage(
            {
              v: 1,
              type: "bo-result",
              nonce,
              ok: result.ok,
              level: result.level,
              message: result.message,
            },
            WINGCLUB_ORIGIN,
          );
          setLevel(result.level);
          setTitle(
            result.level === "ok"
              ? "บันทึกแล้ว"
              : result.level === "partial"
                ? "บันทึกไม่ครบ"
                : "ทำไม่สำเร็จ",
          );
          setMessage(result.message);
        })
        .catch((error: unknown) => {
          const message =
            error instanceof Error && error.message ? error.message : "บันทึกไม่สำเร็จ";
          window.opener?.postMessage(
            { v: 1, type: "bo-result", nonce, ok: false, level: "error", message },
            WINGCLUB_ORIGIN,
          );
          setLevel("error");
          setTitle("ทำไม่สำเร็จ");
          setMessage(message);
        });
    };
    window.addEventListener("message", onMessage);
    hello();
    const timer = window.setInterval(hello, 500);
    const stopHello = window.setTimeout(() => window.clearInterval(timer), 5 * 60_000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.clearTimeout(stopHello);
      window.removeEventListener("message", onMessage);
    };
  }, [kind, nonce, push]);

  const tone =
    level === "ok"
      ? "text-success"
      : level === "partial"
        ? "text-primary-soft"
        : level === "error"
          ? "text-destructive"
          : "text-foreground";
  return (
    <div className="grid min-h-screen place-items-center px-4 py-8">
      <section className="w-full max-w-md rounded-2xl border border-border bg-card p-6">
        <h1 className={`font-display text-2xl font-bold ${tone}`}>{title}</h1>
        <p className="mt-3 whitespace-pre-wrap text-sm leading-6">{message}</p>
        <button
          type="button"
          onClick={() => window.close()}
          className="mt-5 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
        >
          ปิดหน้าต่าง
        </button>
      </section>
    </div>
  );
}
