import { afterEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { withdrawalDay, WITHDRAWAL_UNCERTAIN, DEPOSIT_PENDING_MESSAGE, DEPOSIT_VERIFIED_MESSAGE } from "./withdrawal";
import { readWithdrawal, startCcpayImport, startWithdrawal } from "./withdrawal.server";

const id = "a0f50b45-593b-43aa-b795-90952b83b233";
const running = { id, day: "2024-02-29", kind: "both", status: "running" };
function setup(body: unknown = running) {
  vi.stubEnv("WITHDRAWAL_RUNNER_URL", "https://runner.example.com/");
  vi.stubEnv("WITHDRAWAL_RUNNER_SECRET", "x".repeat(32));
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => body });
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("withdrawal date", () => {
  it("converts BE tabs, rejecting legacy tabs and invalid or pre-2000 dates", () => {
    expect(withdrawalDay("29/02/67")).toBe("2024-02-29");
    expect(withdrawalDay("01/01/43")).toBe("2000-01-01");
    for (const tab of ["290267", "31/12/42", "29/02/66", "31/04/67", "00/01/67", "01/13/67", "1/2/67", "summary"]) expect(() => withdrawalDay(tab)).toThrow();
  });
  it("uses Bangkok midnight for future rejection", () => {
    expect(() => withdrawalDay("01/03/67", new Date("2024-02-29T16:59:59Z"))).toThrow();
    expect(withdrawalDay("01/03/67", new Date("2024-02-29T17:00:00Z"))).toBe("2024-03-01");
  });
});

describe("withdrawal proxy", () => {
  it.each(["WITHDRAWAL_RUNNER_URL", "WITHDRAWAL_RUNNER_SECRET"])("rejects missing %s before fetch", async (key) => {
    const fetcher = setup(); vi.stubEnv(key, undefined);
    await expect(startWithdrawal({ tab: "29/02/67" })).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects HTTP redirects without returning their body", async () => {
    const fetcher = setup();
    const json = vi.fn().mockResolvedValue({ secret: "private" });
    fetcher.mockResolvedValue({ ok: false, status: 302, json });
    await expect(startWithdrawal({ tab: "29/02/67" })).rejects.toThrow(WITHDRAWAL_UNCERTAIN);
    expect(json).not.toHaveBeenCalled(); expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ redirect: "error" }));
  });
  it("rejects mismatched start days and valid but mismatched status UUIDs", async () => {
    setup({ ...running, day: "2024-02-28" });
    await expect(startWithdrawal({ tab: "29/02/67" })).rejects.toThrow(WITHDRAWAL_UNCERTAIN);
    setup({ ...running, id: "b0f50b45-593b-43aa-b795-90952b83b233" });
    await expect(readWithdrawal({ tab: "29/02/67", id })).rejects.toThrow(WITHDRAWAL_UNCERTAIN);
  });
  it("posts only the selected day with kind both and keeps authorization server-side", async () => {
    const fetcher = setup({ ...running, secret: "private" });
    expect(await startWithdrawal({ tab: "29/02/67" })).toEqual(running);
    expect(fetcher).toHaveBeenCalledWith("https://runner.example.com/jobs", expect.objectContaining({
      method: "POST", redirect: "error", body: '{"day":"2024-02-29","kind":"both"}',
      headers: { Authorization: `Bearer ${"x".repeat(32)}`, "Content-Type": "application/json" },
      signal: expect.any(AbortSignal),
    }));
  });
  it("forwards a bounded CSV to the runner and handles rejection without echoing data", async () => {
    const fetcher = setup();
    const csv = 'สรุปวัน,2024-02-29\n';
    const json = vi.fn().mockResolvedValue({ private: csv });
    fetcher.mockResolvedValue({ ok: false, status: 422, json });
    await expect(startCcpayImport({ tab: "29/02/67", csv })).resolves.toEqual({ status: "invalid-csv" });
    expect(fetcher).toHaveBeenCalledWith("https://runner.example.com/jobs", expect.objectContaining({ body: JSON.stringify({ day: "2024-02-29", kind: "withdraw", csv }) }));
    expect(json).not.toHaveBeenCalled();
    fetcher.mockClear();
    await expect(startCcpayImport({ tab: "29/02/67", csv: "ก".repeat(50_000) })).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockResolvedValue({ ok: true, json: async () => running });
    await expect(startCcpayImport({ tab: "29/02/67", csv })).rejects.toThrow(WITHDRAWAL_UNCERTAIN);
    const withdrawalOnly = { ...running, kind: "withdraw" };
    fetcher.mockResolvedValue({ ok: true, json: async () => withdrawalOnly });
    await expect(startCcpayImport({ tab: "29/02/67", csv })).resolves.toEqual(withdrawalOnly);
  });
  it("reports a runner that never started as a safe, specific CCPay retry", async () => {
    const fetcher = setup();
    const csv = 'สรุปวัน,2024-02-29\n';
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    for (const [status, text] of [[502, "npm.cmd run runner"], [530, "tunnel ปิดอยู่"], [401, "WITHDRAWAL_RUNNER_SECRET"], [409, "กำลังทำงานอื่น"], [400, "รุ่นเก่า"]] as const) {
      fetcher.mockResolvedValueOnce({ ok: false, status, json: vi.fn() });
      const out = await startCcpayImport({ tab: "29/02/67", csv });
      expect(out).toMatchObject({ status: "not-started" });
      expect((out as { reason: string }).reason).toContain(text);
    }
    fetcher.mockRejectedValueOnce(Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } }));
    await expect(startCcpayImport({ tab: "29/02/67", csv })).resolves.toMatchObject({ status: "not-started", reason: expect.stringContaining("tunnel") });
    fetcher.mockRejectedValueOnce(Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } }));
    await expect(startCcpayImport({ tab: "29/02/67", csv })).rejects.toThrow(WITHDRAWAL_UNCERTAIN);
    fetcher.mockResolvedValueOnce({ ok: false, status: 524, json: vi.fn() });
    await expect(startCcpayImport({ tab: "29/02/67", csv })).rejects.toThrow(WITHDRAWAL_UNCERTAIN);
    vi.stubEnv("WITHDRAWAL_RUNNER_SECRET", "short");
    await expect(startCcpayImport({ tab: "29/02/67", csv })).resolves.toMatchObject({ status: "not-started", reason: expect.stringContaining("ยังไม่ได้ตั้งค่า") });
    expect(warn.mock.calls.flat().join(" ")).not.toMatch(/runner\.example|xxxx|สรุปวัน/);
  });
  it("keeps a lost job uncertain but explains it", async () => {
    const fetcher = setup();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fetcher.mockResolvedValueOnce({ ok: false, status: 404, json: vi.fn() });
    await expect(readWithdrawal({ tab: "29/02/67", id })).rejects.toThrow(/ไม่พบงานนี้.*ไม่ลองซ้ำอัตโนมัติ/);
  });
  it.each(["http://runner.test", "https://u:p@runner.test", "https://runner.test/jobs", "https://runner.test/?x=1", "https://runner.test/#x", "https://runner.test/a/..", "https://runner.test/?", "https://runner.test/#"])("rejects non-origin URL %s before fetch", async (url) => {
    const fetcher = setup(); vi.stubEnv("WITHDRAWAL_RUNNER_URL", url);
    await expect(startWithdrawal({ tab: "29/02/67" })).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects short secrets and invalid inputs before fetch", async () => {
    const fetcher = setup(); vi.stubEnv("WITHDRAWAL_RUNNER_SECRET", "short");
    await expect(startWithdrawal({ tab: "29/02/67" })).rejects.toThrow();
    await expect(readWithdrawal({ tab: "29/02/67", id: "../secrets" })).rejects.toThrow();
    await expect(startWithdrawal({ tab: "31/02/67" })).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("validates legacy status identity and result, strips upstream error text", async () => {
    setup({ ...running, status: "error", error: "Bearer private", secret: "private" });
    expect(await readWithdrawal({ tab: "29/02/67", id })).toEqual({ ...running, status: "error" });
    for (const body of [{ ...running, day: "2024-03-01" }, { ...running, id: "bad" }, { ...running, status: "success" }, { ...running, kind: "withdraw" }]) {
      setup(body);
      if (body.kind === "withdraw") await expect(startWithdrawal({ tab: "29/02/67" })).rejects.toThrow(WITHDRAWAL_UNCERTAIN);
      else await expect(readWithdrawal({ tab: "29/02/67", id })).rejects.toThrow(WITHDRAWAL_UNCERTAIN);
    }
    const result = { matchedAccounts: 2, changedAccounts: 1, totalAmount: 500, otherSheetAccountsNotInCcpay: 3, tabName: "29/02/67" };
    const legacy = { ...running, kind: "withdraw" };
    setup({ ...legacy, status: "success", result: { ...result, secret: "private" } });
    expect(await readWithdrawal({ tab: "29/02/67", id })).toEqual({ ...legacy, status: "success", result });
    for (const override of [{ totalAmount: -1 }, { changedAccounts: 3 }, { tabName: "28/02/67" }, { matchedAccounts: 1.5 }]) {
      setup({ ...legacy, status: "success", result: { ...result, ...override } });
      await expect(readWithdrawal({ tab: "29/02/67", id })).rejects.toThrow(WITHDRAWAL_UNCERTAIN);
    }
  });
  it("accepts only a consistent partial both result with the exact safe pending message", async () => {
    const withdrawal = { matchedAccounts: 2, changedAccounts: 1, totalAmount: 500, otherSheetAccountsNotInCcpay: 3, tabName: "29/02/67" };
    const result = {
      kind: "both", tabName: "29/02/67", withdrawal,
      deposit: { status: "pending", message: DEPOSIT_PENDING_MESSAGE },
    };
    setup({ ...running, status: "partial", result: { ...result, secret: "private" } });
    expect(await readWithdrawal({ tab: "29/02/67", id })).toEqual({ ...running, status: "partial", result });
    const invalid = [
      { ...running, kind: "withdraw", status: "partial", result },
      { ...running, status: "success", result },
      { ...running, status: "partial", result: { ...result, kind: "withdraw" } },
      { ...running, status: "partial", result: { ...result, tabName: "28/02/67" } },
      { ...running, status: "partial", result: { ...result, withdrawal: { ...withdrawal, tabName: "28/02/67" } } },
      { ...running, status: "partial", result: { ...result, deposit: { status: "pending", message: "private" } } },
      { ...running, status: "partial", result: { ...result, deposit: { status: "success" } } },
    ];
    for (const body of invalid) {
      setup(body);
      await expect(readWithdrawal({ tab: "29/02/67", id })).rejects.toThrow(WITHDRAWAL_UNCERTAIN);
    }
    setup({ ...running, status: "success", result: { ...result, deposit: { status: "success" } } });
    expect(await readWithdrawal({ tab: "29/02/67", id })).toEqual({
      ...running, status: "success", result: { ...result, deposit: { status: "success" } },
    });
    const verified = {
      status: "verified", message: DEPOSIT_VERIFIED_MESSAGE,
      matchedAccounts: 2, changedAccounts: 1, totalAmount: 1234.5, matchedAmount: 1200,
      normalTransactionCount: 7, unmatchedSourceAccounts: 1, otherSheetAccountsWithoutDeposits: 3,
      nameMismatchAccounts: 1, unmappedBankDirectoryAccounts: 0, floatingCount: 2,
      floatingAmount: 34.5, anomalousRows: 0, excludedBonusRows: 4, excludedOutsideDayRows: 2,
    };
    setup({ ...running, status: "partial", result: { ...result, deposit: { ...verified, private: "secret" } } });
    expect(await readWithdrawal({ tab: "29/02/67", id })).toEqual({
      ...running, status: "partial", result: { ...result, deposit: verified },
    });
    for (const deposit of [
      { ...verified, message: "private" }, { ...verified, totalAmount: -1 },
      { ...verified, changedAccounts: 3 }, { ...verified, normalTransactionCount: 1.5 },
      { ...verified, nameMismatchAccounts: 3 }, { ...verified, matchedAmount: 1234.51 },
    ]) {
      setup({ ...running, status: "partial", result: { ...result, deposit } });
      await expect(readWithdrawal({ tab: "29/02/67", id })).rejects.toThrow(WITHDRAWAL_UNCERTAIN);
    }
  });
  it("sanitizes network errors and aborts timed-out requests without retry", async () => {
    vi.useFakeTimers(); const fetcher = setup();
    fetcher.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => reject(new Error("secret URL")));
    }));
    const promise = expect(startWithdrawal({ tab: "29/02/67" })).rejects.toThrow(WITHDRAWAL_UNCERTAIN);
    await vi.advanceTimersByTimeAsync(15_000); await promise;
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
  it("attaches requireUnlocked to all server functions", () => {
    const source = readFileSync("src/lib/withdrawal.functions.ts", "utf8");
    expect(source.match(/\.middleware\(\[requireUnlocked\]\)/g)).toHaveLength(3);
    expect(source.match(/\.inputValidator\(/g)).toHaveLength(3);
  });
});