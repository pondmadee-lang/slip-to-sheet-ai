import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readOpenAIBalanceImage } from "./balance-openai.server";
const fetchMock = vi.fn();
const value = { is_balance: true, bank: "SCB", account: "xxx6624", balance: 0, certain: true };
const image = "data:image/jpeg;base64,AQID";
beforeEach(() => { vi.stubGlobal("fetch", fetchMock); vi.stubEnv("OPENAI_API_KEY", "fixture"); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.resetAllMocks(); });
function success(result = value) { return Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(result) }] }] }); }
it("uses Terra, private structured output and preserves zero", async () => {
  fetchMock.mockResolvedValue(success()); expect(await readOpenAIBalanceImage(image, "SCB")).toEqual(value);
  const [url, opts] = fetchMock.mock.calls[0]!;
  expect(url).toBe("https://api.openai.com/v1/responses");
  const body = JSON.parse(opts.body);
  expect(body).toMatchObject({ model: "gpt-6.1-terra", store: false, max_output_tokens: 1200, text: { format: { strict: true } } });
  expect(body.tools).toBeUndefined(); expect(body.input[0].content[1].image_url).toBe(image);
});
it("marks contradictory bank branding uncertain", async () => {
  fetchMock.mockResolvedValue(success({ ...value, bank: "KTB" }));
  expect((await readOpenAIBalanceImage(image, "SCB")).certain).toBe(false);
});
it.each(["incomplete", "failed"])("rejects %s responses", async (status) => {
  fetchMock.mockResolvedValue(Response.json({ status, output: [] }));
  await expect(readOpenAIBalanceImage(image)).rejects.toThrow("incomplete");
});
it("does not expose upstream errors or credentials", async () => {
  fetchMock.mockResolvedValue(new Response("secret upstream details", { status: 429 }));
  await expect(readOpenAIBalanceImage(image)).rejects.toThrow("OpenAI balance HTTP 429");
});
it("rejects remote image URLs before requesting", async () => {
  await expect(readOpenAIBalanceImage("https://example.com/image.jpg")).rejects.toThrow(); expect(fetchMock).not.toHaveBeenCalled();
});
it("rejects refusals and invalid numeric output", async () => {
  fetchMock.mockResolvedValue(Response.json({ status: "completed", output: [{ type: "message", content: [{ type: "refusal" }] }] }));
  await expect(readOpenAIBalanceImage(image)).rejects.toThrow();
  fetchMock.mockResolvedValue(success({ ...value, balance: 1e10 }));
  await expect(readOpenAIBalanceImage(image)).rejects.toThrow();
});
