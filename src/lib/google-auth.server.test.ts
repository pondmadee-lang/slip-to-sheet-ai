import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ create: vi.fn(), headers: vi.fn() }));
vi.mock("google-auth-library", () => ({
  JWT: class {
    constructor(options: unknown) {
      mocks.create(options);
    }
    getRequestHeaders() {
      return mocks.headers();
    }
  },
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  vi.clearAllMocks();
});
describe("Google Sheets OAuth", () => {
  it("uses only the Sheets scope and obtains refreshed auth headers server-side", async () => {
    vi.stubEnv(
      "GOOGLE_SERVICE_ACCOUNT_JSON",
      JSON.stringify({ client_email: "test@example.invalid", private_key: "fixture" }),
    );
    mocks.headers.mockResolvedValue(new Headers({ authorization: "Bearer token" }));
    const { googleSheetsHeaders } = await import("./google-auth.server");
    expect((await googleSheetsHeaders())["Authorization"]).toBe("Bearer token");
    await googleSheetsHeaders();
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ scopes: ["https://www.googleapis.com/auth/spreadsheets"] }),
    );
    expect(mocks.headers).toHaveBeenCalledTimes(2);
  });
  it("rejects incomplete configuration before authentication", async () => {
    vi.stubEnv("GOOGLE_SERVICE_ACCOUNT_JSON", "{}");
    const { googleSheetsHeaders } = await import("./google-auth.server");
    await expect(googleSheetsHeaders()).rejects.toThrow("ไม่ครบ");
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
