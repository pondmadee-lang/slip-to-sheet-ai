import { timingSafeEqual } from "node:crypto";
import { telegramCall } from "./telegram.server";

const SLIP_WEBHOOK = "https://slip-to-sheet-ai.pondmadee.workers.dev/api/public/telegram/webhook";
/** Temporary authenticated operations. Never returns tokens, message bodies or raw error URLs. */
export async function handleTelegramDiagnostics(request: Request) {
  const secret = process.env["TELEGRAM_DIAGNOSTIC_SECRET"];
  if (!secret) return new Response("Not found", { status: 404 });
  const actual = Buffer.from(request.headers.get("Authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return new Response("Unauthorized", { status: 401 });
  const body = await request.text();
  if (body !== "status" && body !== "repair-slip-webhook") return new Response("Invalid operation", { status: 400 });
  try {
    const me = (await telegramCall("getMe", {})).result;
    const sharedToken = !!process.env["TELEGRAM_BOT_TOKEN"] && process.env["TELEGRAM_BOT_TOKEN"] === process.env["BALANCE_TELEGRAM_BOT_TOKEN"];
    const key = process.env["TELEGRAM_WEBHOOK_SECRET"];
    if (body === "repair-slip-webhook") {
      if (sharedToken || !key) return Response.json({ error: "Separate slip token and webhook secret required" }, { status: 409 });
      await telegramCall("setWebhook", { url: SLIP_WEBHOOK, secret_token: key, allowed_updates: ["message"], max_connections: 1, drop_pending_updates: false });
    }
    const info = (await telegramCall("getWebhookInfo", {})).result;
    let destination = "none";
    if (info.url) { const url = new URL(info.url); destination = url.origin + url.pathname; }
    const error = String(info.last_error_message ?? "");
    return Response.json({ username: me.username, readsGroupPhotos: !!me.can_read_all_group_messages,
      sharedToken, secretConfigured: !!key, webhookCorrect: info.url === SLIP_WEBHOOK, destination,
      pending: info.pending_update_count, maxConnections: info.max_connections, allowedUpdates: info.allowed_updates,
      lastErrorAt: info.last_error_date ?? null,
      lastErrorKind: /401|unauthoriz/i.test(error) ? "unauthorized" : /404|not found/i.test(error) ? "not-found" : /timeout|timed out/i.test(error) ? "timeout" : error ? "delivery-error" : null,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "Telegram diagnostic failed" }, { status: 503 }); }
}
