import { afterEach, describe, expect, it, vi } from "vitest";
const ledger = vi.hoisted(() => ({ retryUnreadSlips: vi.fn(), repostSlip: vi.fn() }));
vi.mock("./ledger.server", () => ledger);
import { handleWorkerRequest } from "./worker-handler.server";
import { repostOnWorker } from "./worker-client.server";

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetAllMocks(); });
const post = (body: object, token = "Bearer test-server-secret") => new Request("https://worker.example/api/internal/slips", {
  method: "POST", headers: { Authorization: token }, body: JSON.stringify(body),
});

describe("Worker boundary", () => {
  it("has no web UI and does not accept browser server-function paths", async () => {
    expect((await handleWorkerRequest(new Request("https://worker.example/unlock"))).status).toBe(404);
    expect((await handleWorkerRequest(new Request("https://worker.example/_server/test", { method: "POST" }))).status).toBe(404);
  });
  it("rejects missing/incorrect RPC authentication before touching ledger", async () => {
    vi.stubEnv("WORKER_RPC_SECRET", "test-server-secret");
    expect((await handleWorkerRequest(post({ action: "retry" }, ""))).status).toBe(401);
    expect((await handleWorkerRequest(post({ action: "retry" }, "Bearer wrong"))).status).toBe(401);
    expect(ledger.retryUnreadSlips).not.toHaveBeenCalled();
  });
  it("rejects arbitrary commands and forwards validated recovery identifiers", async () => {
    vi.stubEnv("WORKER_RPC_SECRET", "test-server-secret");
    expect((await handleWorkerRequest(post({ action: "deleteAll" }))).status).toBe(400);
    ledger.repostSlip.mockResolvedValue({ row: 4 });
    const r = await handleWorkerRequest(post({ action: "repost", tab: "28/10/69", msgId: "123", chatId: "456" }));
    expect(await r.json()).toEqual({ result: { row: 4 } });
    expect(ledger.repostSlip).toHaveBeenCalledWith("28/10/69", "123", undefined, undefined, "456");
  });
  it("does not expose upstream error details", async () => {
    vi.stubEnv("WORKER_RPC_SECRET", "test-server-secret");
    ledger.retryUnreadSlips.mockRejectedValue(new Error("sensitive upstream data"));
    const r = await handleWorkerRequest(post({ action: "retry" }));
    expect(r.status).toBe(503);
    expect(await r.text()).not.toContain("sensitive");
  });
  it("web recovery sends server authentication to the fixed Worker route", async () => {
    vi.stubEnv("WORKER_BACKEND_URL", "https://worker.example");
    vi.stubEnv("WORKER_RPC_SECRET", "test-server-secret");
    const fetcher = vi.fn().mockResolvedValue(Response.json({ result: { row: 4 } }));
    vi.stubGlobal("fetch", fetcher);
    expect(await repostOnWorker({ tab: "28/10/69", msgId: "123" })).toEqual({ row: 4 });
    expect(fetcher).toHaveBeenCalledWith(new URL("https://worker.example/api/internal/slips"), expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer test-server-secret" }), redirect: "error",
    }));
  });
});
