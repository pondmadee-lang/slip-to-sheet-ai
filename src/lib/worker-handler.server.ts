import { timingSafeEqual } from "node:crypto";
import { z } from "zod";

const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("balance-status") }).strict(),
  z.object({ action: z.literal("balance-connect") }).strict(),
  z.object({ action: z.literal("retry") }).strict(),
  z.object({ action: z.literal("repost"), tab: z.string().min(1).max(20), msgId: z.string().min(1).max(40),
    chatId: z.string().max(40).optional(), from: z.string().max(200).optional(), to: z.string().max(200).optional() }).strict(),
]);

export async function handleWorkerRequest(request: Request): Promise<Response> {
  const path = new URL(request.url).pathname;
  if (path === "/health" && request.method === "GET")
    return Response.json({ ok: true, service: "telegram-gemini-worker", balanceMode: process.env["BALANCE_MODE"] === "disabled" ? "disabled" : process.env["BALANCE_MODE"] === "live" ? "live" : "test" });
  if (request.method !== "POST") return new Response("Not found", { status: 404 });
  if (path === "/api/internal/telegram-diagnostics")
    return (await import("./telegram-diagnostics.server")).handleTelegramDiagnostics(request);
  if (path === "/api/internal/balance-test")
    return (await import("./balance-test.server")).handleBalanceImageTest(request);
  if (path === "/api/internal/openai-balance-test")
    return (await import("./balance-test.server")).handleBalanceImageTest(request, true);
  if (path === "/api/internal/balance-recheck")
    return (await import("./balance-recheck.server")).handleBalanceRecheck(request);
  if (path === "/api/internal/somrak-correction")
    return (await import("./somrak-correction.server")).correctSomrak(request);
  if (path === "/api/internal/closed-row-cleanup")
    return (await import("./closed-row-cleanup.server")).cleanupClosedRows(request);
  if (path === "/api/public/telegram/webhook")
    return (await import("./telegram-webhook.server")).handleTelegramWebhook(request);
  if (path === "/api/public/telegram/balance-webhook")
    return (await import("./balance-webhook.server")).handleBalanceWebhook(request);
  if (path !== "/api/internal/slips") return new Response("Not found", { status: 404 });
  const secret = process.env["WORKER_RPC_SECRET"];
  if (!secret) return new Response("Not configured", { status: 503 });
  const actual = Buffer.from(request.headers.get("Authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return new Response("Unauthorized", { status: 401 });
  const body = await request.text();
  if (body.length > 4096) return new Response("Payload too large", { status: 413 });
  let data: z.infer<typeof command>;
  try { data = command.parse(JSON.parse(body)); }
  catch { return new Response("Invalid command", { status: 400 }); }
  try {
    if (data.action === "balance-status" || data.action === "balance-connect") {
      const setup = await import("./balance-setup.server");
      return Response.json({ result: await setup.balanceBotSetup(data.action === "balance-connect") });
    }
    const ledger = await import("./ledger.server");
    const result = data.action === "retry" ? await ledger.retryUnreadSlips(10)
      : await ledger.repostSlip(data.tab, data.msgId, data.from, data.to, data.chatId);
    return Response.json({ result });
  } catch {
    return Response.json({ error: "Slip processing failed; check Slip Log before retrying" }, { status: 503 });
  }
}
