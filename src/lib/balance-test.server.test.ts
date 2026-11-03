import { afterEach, expect, it, vi } from "vitest";
const ai = vi.hoisted(() => ({ readBalanceImage: vi.fn() }));
const openai = vi.hoisted(() => ({ readOpenAIBalanceImage: vi.fn() }));
vi.mock("./balance-openai.server", () => openai);
vi.mock("./balance-ai.server", () => ai);
import { handleBalanceImageTest } from "./balance-test.server";
it("isolates OpenAI diagnostics from live processing and requires a separate temporary secret", async () => {
  vi.stubEnv("BALANCE_MODE", "live"); vi.stubEnv("OPENAI_BALANCE_TEST_SECRET", "");
  expect((await handleBalanceImageTest(request(), true)).status).toBe(404);
  vi.stubEnv("OPENAI_BALANCE_TEST_SECRET", "test-only-key");
  expect((await handleBalanceImageTest(request("wrong"), true)).status).toBe(401);
  openai.readOpenAIBalanceImage.mockResolvedValue({ balance: 500 });
  expect((await handleBalanceImageTest(request(), true)).status).toBe(200);
  expect(openai.readOpenAIBalanceImage).toHaveBeenCalledOnce();
  expect(ai.readBalanceImage).not.toHaveBeenCalled();
});
afterEach(() => { vi.unstubAllEnvs(); vi.resetAllMocks(); });
const request = (token = "Bearer test-only-key", mime = "image/jpeg") => new Request("https://worker.example/api/internal/balance-test", {
  method: "POST", headers: { Authorization: token, "Content-Type": mime }, body: new Uint8Array([1, 2, 3]),
});
it("is disabled without temporary credentials or in live mode", async () => {
  vi.stubEnv("BALANCE_TEST_SECRET", "");
  expect((await handleBalanceImageTest(request())).status).toBe(404);
  vi.stubEnv("BALANCE_TEST_SECRET", "test-only-key"); vi.stubEnv("BALANCE_MODE", "live");
  expect((await handleBalanceImageTest(request())).status).toBe(404);
  expect(ai.readBalanceImage).not.toHaveBeenCalled();
});
it("authenticates before OCR and returns raw test results without side effects", async () => {
  vi.stubEnv("BALANCE_TEST_SECRET", "test-only-key"); vi.stubEnv("BALANCE_MODE", "test");
  expect((await handleBalanceImageTest(request("wrong"))).status).toBe(401);
  expect((await handleBalanceImageTest(request(undefined, "text/html"))).status).toBe(400);
  expect(ai.readBalanceImage).not.toHaveBeenCalled();
  ai.readBalanceImage.mockResolvedValue({ bank: "SCB", balance: 500.75 });
  const r = await handleBalanceImageTest(request());
  expect(await r.json()).toEqual({ testOnly: true, result: { bank: "SCB", balance: 500.75 } });
  expect(ai.readBalanceImage).toHaveBeenCalledWith("data:image/jpeg;base64,AQID", undefined);
});
