import type * as Ledger from "./ledger.server";

// Called only by gated server functions. Never expose the token in the browser.
async function callWorker<T>(body: object): Promise<T> {
  const base = process.env["WORKER_BACKEND_URL"], token = process.env["WORKER_RPC_SECRET"];
  if (!base || !token) throw new Error("ยังไม่ได้ตั้งการเชื่อมต่อ Cloudflare Worker");
  const url = new URL(base);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash)
    throw new Error("WORKER_BACKEND_URL ต้องเป็น HTTPS URL");
  let response: Response;
  try {
    response = await fetch(new URL("/api/internal/slips", url), {
      method: "POST", redirect: "error",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body), signal: AbortSignal.timeout(280_000),
    });
  } catch { throw new Error("ติดต่อ Cloudflare Worker ไม่สำเร็จ กรุณาตรวจสถานะก่อนลองใหม่"); }
  if (!response.ok) throw new Error(`Cloudflare Worker ทำงานไม่สำเร็จ (${response.status}) กรุณาตรวจ Slip Log ก่อนลองใหม่`);
  return (await response.json() as { result: T }).result;
}

export function retrySlipsOnWorker() {
  return callWorker<Awaited<ReturnType<typeof Ledger.retryUnreadSlips>>>({ action: "retry" });
}

export function balanceSetupOnWorker(connect = false) {
  return callWorker<import("./balance-setup.server").BalanceBotSetup>({ action: connect ? "balance-connect" : "balance-status" });
}

export function repostOnWorker(data: { tab: string; msgId: string; from?: string | undefined; to?: string | undefined; chatId?: string | undefined }) {
  return callWorker<Awaited<ReturnType<typeof Ledger.repostSlip>>>({ action: "repost", ...data });
}
