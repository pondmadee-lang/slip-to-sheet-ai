import { beforeEach, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ session: vi.fn(), push: vi.fn() }));
vi.mock("@tanstack/react-start/server", () => ({ useSession: mocks.session }));
vi.mock("@tanstack/react-start", () => ({
  createMiddleware: () => ({ server: (fn: unknown) => fn }),
  createServerFn: () => {
    let middleware: ((arg: { next: () => Promise<unknown> }) => Promise<unknown>)[] = [];
    let validate = (data: unknown) => data;
    const chain = {
      middleware: (fns: typeof middleware) => {
        middleware = fns;
        return chain;
      },
      inputValidator: (fn: typeof validate) => {
        validate = fn;
        return chain;
      },
      handler: (fn: (arg: { data: unknown }) => Promise<unknown>) => (arg: { data: unknown }) => {
        const invoke = (i: number): Promise<unknown> =>
          i < middleware.length
            ? middleware[i]!({ next: () => invoke(i + 1) })
            : fn({ data: validate(arg.data) });
        return invoke(0);
      },
    };
    return chain;
  },
}));
vi.mock("./bo-push.server", () => ({ pushDirectImport: mocks.push }));
import { pushDirectImport } from "./admin.functions";

const payload = {
  capturedAt: 10,
  title: "รายการเติมเงิน",
  headers: ["To", "ยอดเงิน", "n"],
  rows: [] as string[][],
  summed: true as const,
};
beforeEach(() => {
  vi.clearAllMocks();
  mocks.push.mockResolvedValue({ ok: true, level: "ok", message: "บันทึกแล้ว" });
});

it("rejects a locked session before parsing the import", async () => {
  mocks.session.mockResolvedValue({ data: {} });
  await expect(pushDirectImport({ data: { kind: "deposit", payload } })).rejects.toThrow();
  expect(mocks.push).not.toHaveBeenCalled();
});

it("rejects a malformed payload and accepts an unlocked session", async () => {
  mocks.session.mockResolvedValue({ data: { unlocked: true } });
  await expect(
    pushDirectImport({ data: { kind: "deposit", payload: { title: "x" } } }),
  ).rejects.toThrow("ข้อมูลจากหน้าเว็บไม่ถูกต้อง (capturedAt)");
  expect(mocks.push).not.toHaveBeenCalled();
  await pushDirectImport({ data: { kind: "deposit", payload } });
  expect(mocks.push).toHaveBeenCalledExactlyOnceWith("deposit", payload);
});
