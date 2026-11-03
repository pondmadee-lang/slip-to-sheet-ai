import { afterEach, expect, it, vi } from "vitest";
const call = vi.hoisted(() => vi.fn());
vi.mock("./telegram.server", () => ({ telegramCall: call }));
import { balanceBotSetup } from "./balance-setup.server";
afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });
const me = { id: 123, username: "Helpmeanythingbot", can_read_all_group_messages: true };
it("discovers only the requested group from explicit commands without acknowledging updates", async () => {
  call.mockImplementation(async (method: string) => ({ result: method === "getMe" ? me : method === "getWebhookInfo" ? { url: "" } : [
    { message: { chat: { id: -123, title: "ห้องส่งรูปปิดยอดรายวัน WC", type: "supergroup" }, text: "/start@Helpmeanythingbot" } },
    { message: { chat: { id: -456, title: "Other", type: "supergroup" }, text: "/start@Helpmeanythingbot" } },
  ] }));
  expect((await balanceBotSetup()).groups).toEqual([{ id: "-123", title: "ห้องส่งรูปปิดยอดรายวัน WC" }]);
  expect(call).toHaveBeenCalledWith("getUpdates", { timeout: 0, limit: 100 }, "balance");
  expect(call.mock.calls.some(([m]) => m === "setWebhook")).toBe(false);
});
it("refuses a different bot before reading messages", async () => {
  call.mockResolvedValue({ result: { ...me, username: "wrongbot" } });
  await expect(balanceBotSetup()).rejects.toThrow("Wrong balance bot"); expect(call).toHaveBeenCalledTimes(1);
});
it("registers only the fixed route with an independent secret and does not drop pending messages", async () => {
  vi.stubEnv("BALANCE_TELEGRAM_CHAT_ID", "-123"); vi.stubEnv("BALANCE_TELEGRAM_WEBHOOK_SECRET", "test-secret");
  call.mockImplementation(async (method: string) => ({ result: method === "getMe" ? me : method === "getWebhookInfo" ? { url: "https://slip-to-sheet-ai.pondmadee.workers.dev/api/public/telegram/balance-webhook" } : method === "getChat" ? { title: "ห้องส่งรูปปิดยอดรายวัน WC", type: "supergroup" } : { status: "member" } }));
  const result = await balanceBotSetup(true);
  expect(result.connected).toBe(true); expect(JSON.stringify(result)).not.toContain("test-secret");
  expect(call).toHaveBeenCalledWith("setWebhook", expect.objectContaining({ secret_token: "test-secret", max_connections: 1, drop_pending_updates: false }), "balance");
});
it("refuses registration when ordinary photos cannot be received", async () => {
  vi.stubEnv("BALANCE_TELEGRAM_CHAT_ID", "-123"); vi.stubEnv("BALANCE_TELEGRAM_WEBHOOK_SECRET", "test-secret");
  call.mockImplementation(async (method: string) => ({ result: method === "getMe" ? { ...me, can_read_all_group_messages: false } : method === "getWebhookInfo" ? { url: "" } : method === "getChat" ? { title: "ห้องส่งรูปปิดยอดรายวัน WC", type: "group" } : { status: "member" } }));
  await expect(balanceBotSetup(true)).rejects.toThrow("setup incomplete"); expect(call.mock.calls.some(([m]) => m === "setWebhook")).toBe(false);
});
