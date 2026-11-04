import { beforeEach, afterEach, expect, it, vi } from "vitest";
const mock = vi.hoisted(() => ({ readBalanceEvidence: vi.fn(), logBalanceEvidence: vi.fn(), closingReport: vi.fn(), downloadAsDataUrl: vi.fn(), telegramCall: vi.fn(), readBalanceImage: vi.fn() }));
vi.mock("./closing.server", () => mock);
vi.mock("./telegram.server", () => mock);
vi.mock("./balance-ai.server", () => mock);
import { handleBalanceWebhook } from "./balance-webhook.server";
it("acknowledges disabled bot photos without reading OCR or writing sheets", async () => {
  vi.stubEnv("BALANCE_MODE", "disabled"); vi.stubEnv("BALANCE_TELEGRAM_WEBHOOK_SECRET", "test-secret");
  vi.stubEnv("BALANCE_TELEGRAM_CHAT_ID", "-123"); vi.stubEnv("BALANCE_TELEGRAM_BOT_TOKEN", "fixture");
  const response = await handleBalanceWebhook(request());
  expect(await response.json()).toEqual({ ok: true, disabled: true });
  expect(mock.readBalanceImage).not.toHaveBeenCalled(); expect(mock.logBalanceEvidence).not.toHaveBeenCalled();
});
const message = { message_id: 12, date: 1793638800, chat: { id: -123 }, caption: "KKP ปิดยอด 02/11/69", photo: [{ file_id: "photo" }] };
const request = (msg = message, secret = "test-secret") => new Request("https://example.com/api/public/telegram/balance-webhook", { method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": secret }, body: JSON.stringify({ message: msg }) });
beforeEach(() => {
  vi.stubEnv("BALANCE_MODE", "live");
  vi.stubEnv("BALANCE_TELEGRAM_BOT_TOKEN", "test-token"); vi.stubEnv("BALANCE_TELEGRAM_WEBHOOK_SECRET", "test-secret"); vi.stubEnv("BALANCE_TELEGRAM_CHAT_ID", "-123");
  mock.readBalanceEvidence.mockResolvedValue([]); mock.logBalanceEvidence.mockResolvedValue(2); mock.downloadAsDataUrl.mockResolvedValue("image"); mock.telegramCall.mockResolvedValue({});
  mock.closingReport.mockResolvedValue({ tabs: ["02/11/69"], headers: [{ column: "U" }, { column: "V" }, { column: "AF" }], rows: [{ values: ["A KKP 0123456789", "KKP", "0.00"], status: "matched", difference: 0 }] });
  mock.readBalanceImage.mockResolvedValue({ is_balance: true, certain: true, bank: "KKP", account: "0123456789", balance: 0 });
});
afterEach(() => { vi.resetAllMocks(); vi.unstubAllEnvs(); });
it.each(["test", "", "unknown"])("never accesses Sheets in %s mode, including OCR failures", async (mode) => {
  vi.stubEnv("BALANCE_MODE", mode);
  const response = await handleBalanceWebhook(request());
  expect(await response.json()).toEqual({ ok: true, testOnly: true });
  expect(mock.readBalanceImage).toHaveBeenCalledOnce();
  expect(mock.telegramCall).toHaveBeenCalledWith("sendMessage", expect.objectContaining({ text: expect.stringContaining("ไม่บันทึกลงตารางเทพ") }), "balance");
  mock.readBalanceImage.mockRejectedValueOnce(new Error("private upstream error"));
  await handleBalanceWebhook(request());
  expect(mock.logBalanceEvidence).not.toHaveBeenCalled();
  expect(mock.readBalanceEvidence).not.toHaveBeenCalled();
  expect(mock.closingReport).not.toHaveBeenCalled();
  expect(JSON.stringify(mock.telegramCall.mock.calls)).not.toContain("private upstream");
});
it("fails closed before any reads for missing configuration and invalid secret", async () => {
  expect((await handleBalanceWebhook(request(message, "wrong"))).status).toBe(401);
  vi.stubEnv("BALANCE_TELEGRAM_CHAT_ID", "");
  expect((await handleBalanceWebhook(request())).status).toBe(503);
  expect(mock.readBalanceEvidence).not.toHaveBeenCalled();
});
it("ignores other groups", async () => {
  await handleBalanceWebhook(request({ ...message, chat: { id: -999 } }));
  expect(mock.readBalanceEvidence).not.toHaveBeenCalled(); expect(mock.telegramCall).not.toHaveBeenCalled();
});
it("never imports old test messages after live activation", async () => {
  vi.stubEnv("BALANCE_LIVE_FROM", new Date((message.date + 1) * 1000).toISOString());
  const response = await handleBalanceWebhook(request());
  expect(await response.json()).toMatchObject({ skipped: "before-live-activation" });
  expect(mock.readBalanceEvidence).not.toHaveBeenCalled(); expect(mock.logBalanceEvidence).not.toHaveBeenCalled();
});
it("passes explicit bank to live OCR and refuses bankless photos", async () => {
  await handleBalanceWebhook(request());
  expect(mock.readBalanceImage).toHaveBeenCalledWith("image", "KKP");
  mock.readBalanceImage.mockClear();
  await handleBalanceWebhook(request({ ...message, caption: "ปิดยอด 02/11/69" }));
  expect(mock.readBalanceImage).not.toHaveBeenCalled();
  expect(mock.logBalanceEvidence.mock.calls.at(-1)![0].state).toBe("unreadable");
});
it("logs before OCR, selects separate bot and preserves zero balances", async () => {
  expect((await handleBalanceWebhook(request())).status).toBe(200);
  expect(mock.logBalanceEvidence.mock.calls[0]![0].state).toBe("received");
  expect(mock.logBalanceEvidence.mock.invocationCallOrder[0]).toBeLessThan(mock.readBalanceImage.mock.invocationCallOrder[0]!);
  expect(mock.downloadAsDataUrl).toHaveBeenCalledWith("photo", "balance");
  expect(mock.logBalanceEvidence.mock.calls[1]![0]).toMatchObject({ state: "read", day: "02/11/69", balance: 0, account: "A KKP 0123456789" });
  expect(mock.telegramCall).toHaveBeenCalledWith("sendMessage", expect.objectContaining({ chat_id: "-123", text: expect.stringContaining("🟢") }), "balance");
});
it("uses original Telegram send time before 01:00, even when processed later", async () => {
  await handleBalanceWebhook(request({ ...message, caption: "KKP", date: Date.parse("2026-11-03T00:59:59+07:00") / 1000 }));
  expect(mock.readBalanceImage).toHaveBeenCalledOnce();
  expect(mock.logBalanceEvidence.mock.calls[1]![0]).toMatchObject({ day: "02/11/69", state: "read" });
});
it("rejects invalid explicit dates without OCR", async () => {
  await handleBalanceWebhook(request({ ...message, caption: "ปิดยอด 31/11/69" }));
  expect(mock.readBalanceImage).not.toHaveBeenCalled();
  expect(mock.logBalanceEvidence.mock.calls[1]![0]).toMatchObject({ day: "", state: "unreadable" });
});
it("deduplicates completed Telegram retries and handles OCR failures", async () => {
  mock.readBalanceEvidence.mockResolvedValueOnce([{ chat: "-123", message: "12", state: "read" }]);
  await handleBalanceWebhook(request()); expect(mock.logBalanceEvidence).not.toHaveBeenCalled();
  mock.readBalanceImage.mockRejectedValueOnce(new Error("upstream secret"));
  await handleBalanceWebhook(request());
  expect(mock.logBalanceEvidence.mock.calls.at(-1)![0]).toMatchObject({ state: "unreadable", balance: null });
  expect(JSON.stringify(mock.telegramCall.mock.calls)).not.toContain("upstream secret");
});
