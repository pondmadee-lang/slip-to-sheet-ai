import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readSlip } from "./ai.server";
const image = "data:image/png;base64,aW1hZ2U=";
const slip = {
  is_slip: true,
  from_bank: "BBL",
  from_name: "Test",
  from_account: "xxx-x-01234-x",
  to_bank: "KTB",
  to_name: "Example",
  to_account: "0012345678",
  amount: 1234.5,
  fee: null,
  date: "28/10/2569",
  time: "09:00",
  reference: "TEST-REF",
};
const response = (value: unknown, finishReason = "STOP") =>
  Response.json({
    candidates: [{ finishReason, content: { parts: [{ text: JSON.stringify(value) }] } }],
  });
describe("direct Gemini OCR", () => {
  beforeEach(() => {
    vi.stubEnv("GEMINI_API_KEY", "test-secret");
    vi.stubEnv("GEMINI_MODEL", "gemini-3.8-flash");
    vi.stubEnv("GEMINI_CONFIRM_MODEL", "");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it("sends image data directly to Google and preserves masked/leading-zero accounts", async () => {
    const fetcher = vi.fn().mockResolvedValue(response(slip));
    vi.stubGlobal("fetch", fetcher);
    expect(await readSlip(image)).toEqual(slip);
    const [url, options] = fetcher.mock.calls[0]!;
    expect(url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:generateContent",
    );
    expect(url).not.toContain("test-secret");
    expect(options.headers["x-goog-api-key"]).toBe("test-secret");
    expect(JSON.parse(options.body).contents[0].parts[1].inlineData.data).toBe("aW1hZ2U=");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("rechecks a negative classification before rejecting a real slip", async () => {
    const fetcher = vi
      .fn()
      .mockResolvedValueOnce(response({ ...slip, is_slip: false, amount: null }))
      .mockResolvedValueOnce(response(slip));
    vi.stubGlobal("fetch", fetcher);
    expect((await readSlip(image)).is_slip).toBe(true);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it.each(["MAX_TOKENS", "SAFETY"])("rejects incomplete or blocked output: %s", async (reason) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response(slip, reason)));
    await expect(readSlip(image)).rejects.toThrow("ตอบไม่ครบ");
  });
  it("rejects malformed financial output", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response({ ...slip, amount: "1234" })));
    await expect(readSlip(image)).rejects.toThrow("รูปแบบไม่ถูกต้อง");
  });
  it("fails before a network call when the API key is missing", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    await expect(readSlip(image)).rejects.toThrow("GEMINI_API_KEY");
    expect(f).not.toHaveBeenCalled();
  });
  it("does not expose API error bodies or secrets", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("test-secret sensitive body", { status: 403 })),
    );
    await expect(readSlip(image)).rejects.toThrow("ไม่มีสิทธิ์");
  });
});
