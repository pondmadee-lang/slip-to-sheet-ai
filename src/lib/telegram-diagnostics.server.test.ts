import { afterEach, expect, it, vi } from "vitest";
const call = vi.hoisted(() => vi.fn());
vi.mock("./telegram.server", () => ({ telegramCall: call }));
import { handleTelegramDiagnostics } from "./telegram-diagnostics.server";
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });
const req = (body = "status", token = "Bearer diagnostic") => new Request("https://worker/api/internal/telegram-diagnostics", { method: "POST", headers: { Authorization: token }, body });
it("fails closed before accessing Telegram", async () => {
  vi.stubEnv("TELEGRAM_DIAGNOSTIC_SECRET", ""); expect((await handleTelegramDiagnostics(req())).status).toBe(404);
  vi.stubEnv("TELEGRAM_DIAGNOSTIC_SECRET", "diagnostic"); expect((await handleTelegramDiagnostics(req("status", "wrong"))).status).toBe(401);
  expect(call).not.toHaveBeenCalled();
});
it("repairs only the original slip webhook without dropping pending messages or exposing secrets", async () => {
  vi.stubEnv("TELEGRAM_DIAGNOSTIC_SECRET", "diagnostic"); vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", "private-value");
  call.mockImplementation(async (method: string) => ({ result: method === "getMe" ? { username: "slipbot" } : { url: "https://example.com/path?private-value", pending_update_count: 3, last_error_message: "Unauthorized private-value" } }));
  const r = await handleTelegramDiagnostics(req("repair-slip-webhook"));
  expect(call).toHaveBeenCalledWith("setWebhook", expect.objectContaining({ url: "https://slip-to-sheet-ai.pondmadee.workers.dev/api/public/telegram/webhook", drop_pending_updates: false, secret_token: "private-value" }));
  expect(await r.text()).not.toContain("private-value");
});
