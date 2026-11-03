import { afterEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ evidence: vi.fn(), log: vi.fn(), report: vi.fn(), ocr: vi.fn(), download: vi.fn() }));
vi.mock("./closing.server", () => ({ readBalanceEvidence: mocks.evidence, logBalanceEvidence: mocks.log, closingReport: mocks.report }));
vi.mock("./balance-openai.server", () => ({ readOpenAIBalanceImage: mocks.ocr }));
vi.mock("./telegram.server", () => ({ downloadAsDataUrl: mocks.download }));
import { handleBalanceRecheck } from "./balance-recheck.server";
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });
const request = (key = "test") => new Request("https://worker.example", { method: "POST", headers: { Authorization: `Bearer ${key}` } });
it("fails closed without secret and rejects incorrect keys before reading data", async () => {
  vi.stubEnv("BALANCE_RECHECK_SECRET", ""); vi.stubEnv("BALANCE_TELEGRAM_CHAT_ID", "group");
  expect((await handleBalanceRecheck(request())).status).toBe(404);
  vi.stubEnv("BALANCE_RECHECK_SECRET", "test"); expect((await handleBalanceRecheck(request("wrong"))).status).toBe(401);
  expect(mocks.evidence).not.toHaveBeenCalled();
});
it("rechecks at most three photos, uses no guessed bank and preserves original date", async () => {
  vi.stubEnv("BALANCE_RECHECK_SECRET", "test"); vi.stubEnv("BALANCE_TELEGRAM_CHAT_ID", "group");
  mocks.evidence.mockResolvedValue(Array.from({ length: 4 }, (_, i) => ({ chat: "group", message: String(i + 1), file: "file", sentAt: "2026-11-03T17:05:00Z", day: "03/11/69", note: "", state: "read" })));
  mocks.report.mockResolvedValue({ tab: "03/11/69", tabs: ["03/11/69"], rows: [{ values: ["บัญชี SCB 1234567890", "SCB"] }] });
  mocks.download.mockResolvedValue("image"); mocks.ocr.mockResolvedValue({ is_balance: true, bank: "SCB", account: "1234567890", balance: 100, certain: true });
  const response = await handleBalanceRecheck(request());
  expect(await response.json()).toEqual({ checked: 3, matched: 3, unreadable: 0, remaining: 1 });
  expect(mocks.ocr).toHaveBeenCalledWith("image");
  expect(mocks.log).toHaveBeenCalledTimes(3);
  expect(mocks.log.mock.calls[0]![0]).toMatchObject({ day: "03/11/69", account: "บัญชี SCB 1234567890", note: "Terra recheck: matched" });
});
