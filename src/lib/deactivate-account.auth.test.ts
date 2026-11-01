import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ session: vi.fn(), deactivate: vi.fn() }));
// Exercise the real gate middleware and endpoint wiring without network or real cookies.
vi.mock("@tanstack/react-start/server", () => ({ useSession: mocks.session }));
vi.mock("@tanstack/react-start", () => ({
  createMiddleware: () => ({ server: (fn: unknown) => fn }),
  createServerFn: () => {
    let middleware: ((arg: { next: () => Promise<unknown> }) => Promise<unknown>)[] = [];
    let validate = (data: unknown) => data;
    const chain = {
      middleware: (fns: typeof middleware) => { middleware = fns; return chain; },
      inputValidator: (fn: typeof validate) => { validate = fn; return chain; },
      handler: (fn: (arg: { data: unknown }) => Promise<unknown>) => (arg: { data: unknown }) => {
        const invoke = (i: number): Promise<unknown> => i < middleware.length ? middleware[i]!({ next: () => invoke(i + 1) }) : fn({ data: validate(arg.data) });
        return invoke(0);
      },
    }; return chain;
  },
}));
vi.mock("./deactivate-account.server", () => ({ deactivateAccount: mocks.deactivate }));
import { deactivateAccount } from "./admin.functions";
const data = { name: "Fixture SCB 0123456789", bank: "SCB" as const, day: "01/11/69", expectedNet: 0 };
beforeEach(() => { vi.clearAllMocks(); mocks.deactivate.mockResolvedValue({ alreadyClosed: false }); });
it("denies a locked session before calling the mutation", async () => {
  mocks.session.mockResolvedValue({ data: {} });
  await expect(deactivateAccount({ data })).rejects.toThrow(); expect(mocks.deactivate).not.toHaveBeenCalled();
});
it("validates input and permits the existing unlocked app session only", async () => {
  mocks.session.mockResolvedValue({ data: { unlocked: true } });
  await expect(deactivateAccount({ data: { ...data, expectedNet: NaN } })).rejects.toThrow(); expect(mocks.deactivate).not.toHaveBeenCalled();
  await deactivateAccount({ data }); expect(mocks.deactivate).toHaveBeenCalledExactlyOnceWith(data);
});
