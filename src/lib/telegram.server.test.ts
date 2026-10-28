import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { downloadAsDataUrl, telegramCall } from "./telegram.server";
describe("direct Telegram API", () => {
  beforeEach(() => vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:test-secret"));
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });
  it("uses the bot API without connector credentials", async () => {
    const f = vi.fn().mockResolvedValue(Response.json({ ok: true, result: { id: 123 } }));
    vi.stubGlobal("fetch", f);
    await telegramCall("getMe", {});
    expect(f.mock.calls[0]?.[0]).toBe("https://api.telegram.org/bot123:test-secret/getMe");
    expect(f.mock.calls[0]?.[1].headers).toEqual({ "Content-Type": "application/json" });
  });
  it("downloads a getFile response directly and keeps bytes only in memory", async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ ok: true, result: { file_path: "photos/test.png" } }))
      .mockResolvedValueOnce(new Response(new Uint8Array([1, 2, 3])));
    vi.stubGlobal("fetch", f);
    expect(await downloadAsDataUrl("test-file")).toBe("data:image/png;base64,AQID");
    expect(f.mock.calls[1]?.[0]).toBe(
      "https://api.telegram.org/file/bot123:test-secret/photos/test.png",
    );
  });
  it("does not expose error bodies with bot credentials", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("test-secret", { status: 401 })));
    await expect(telegramCall("getMe", {})).rejects.toThrow("Telegram [401]");
  });
  it("fails before networking without a token", async () => {
    vi.stubEnv("TELEGRAM_BOT_TOKEN", "");
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    await expect(telegramCall("getMe", {})).rejects.toThrow("TELEGRAM_BOT_TOKEN");
    expect(f).not.toHaveBeenCalled();
  });
});
