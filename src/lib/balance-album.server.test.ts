import { afterEach, beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ readBalanceImage: vi.fn(), downloadAsDataUrl: vi.fn(), telegramCall: vi.fn(), readBalanceEvidence: vi.fn(), logBalanceEvidence: vi.fn(), closingReport: vi.fn() }));
vi.mock("./balance-ai.server", () => mocks);
vi.mock("./telegram.server", () => mocks);
vi.mock("./closing.server", () => mocks);
import { BalanceAlbum } from "./balance-album.server";
let tasks: Promise<unknown>[], album: BalanceAlbum;
beforeEach(() => {
  vi.useFakeTimers(); tasks = []; album = new BalanceAlbum({ waitUntil: (p) => { tasks.push(p); } });
  vi.stubEnv("BALANCE_MODE", "test"); vi.stubEnv("BALANCE_TELEGRAM_CHAT_ID", "-123");
  vi.stubEnv("BALANCE_TELEGRAM_WEBHOOK_SECRET", "secret"); vi.stubEnv("BALANCE_TELEGRAM_BOT_TOKEN", "token");
  mocks.downloadAsDataUrl.mockResolvedValue("image"); mocks.telegramCall.mockResolvedValue({});
  mocks.readBalanceImage.mockResolvedValue({ is_balance: true, bank: "SCB", account: "xxx-xxx662-4", balance: 500, certain: true });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.resetAllMocks(); });
const request = (id: number, group = "album1", caption?: string) => new Request("https://worker/api/public/telegram/balance-webhook", { method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": "secret" }, body: JSON.stringify({ message: { message_id: id, date: 1793638800, chat: { id: -123 }, media_group_id: group, caption, photo: [{ file_id: `photo${id}` }] } }) });
const flush = async () => { await vi.advanceTimersByTimeAsync(10000); await Promise.all(tasks); };
it("shares a last-arriving caption over ten photos and deduplicates retries without Sheets", async () => {
  for (let i = 1; i <= 10; i++) expect((await album.fetch(request(i, "album1", i === 10 ? "SCB" : undefined))).status).toBe(200);
  await album.fetch(request(1)); await flush();
  expect(mocks.readBalanceImage).toHaveBeenCalledTimes(10);
  expect(mocks.readBalanceImage.mock.calls.every((c) => c[1] === "SCB")).toBe(true);
  expect(mocks.telegramCall).toHaveBeenCalledTimes(10);
  expect(mocks.logBalanceEvidence).not.toHaveBeenCalled(); expect(mocks.closingReport).not.toHaveBeenCalled(); expect(mocks.readBalanceEvidence).not.toHaveBeenCalled();
  await album.fetch(request(1)); expect(mocks.readBalanceImage).toHaveBeenCalledTimes(10);
});
it("keeps concurrent albums separate and handles late photos", async () => {
  await album.fetch(request(20, "scb", "SCB")); await album.fetch(request(30, "uob", "UOB")); await flush();
  await album.fetch(request(21, "scb")); await Promise.all(tasks);
  expect(mocks.readBalanceImage.mock.calls.map((c) => c[1])).toEqual(["SCB", "UOB", "SCB"]);
});
it("never guesses for missing or conflicting album labels", async () => {
  await album.fetch(request(40, "missing"));
  await album.fetch(request(50, "conflict", "SCB")); await album.fetch(request(51, "conflict", "UOB")); await flush();
  expect(mocks.readBalanceImage).not.toHaveBeenCalled(); expect(mocks.telegramCall).toHaveBeenCalledTimes(2);
});
it("processes live albums through evidence logging with the shared bank", async () => {
  vi.stubEnv("BALANCE_MODE", "live");
  mocks.readBalanceEvidence.mockResolvedValue([]);
  mocks.closingReport.mockResolvedValue({ tabs: ["02/11/69"], headers: [{ column: "U" }, { column: "V" }, { column: "AF" }], rows: [{ values: ["A SCB 1852306624", "SCB", "500.00"] }] });
  expect(await (await album.fetch(request(70, "live", "SCB ปิดยอด 02/11/69"))).json()).toMatchObject({ testOnly: false });
  await album.fetch(request(71, "live")); await flush();
  expect(mocks.readBalanceImage).toHaveBeenCalledTimes(2);
  expect(mocks.readBalanceImage.mock.calls.every((c) => c[1] === "SCB")).toBe(true);
  expect(mocks.logBalanceEvidence).toHaveBeenCalledTimes(4);
  expect(mocks.logBalanceEvidence.mock.calls.at(-1)![0]).toMatchObject({ state: "read", balance: 500 });
});
