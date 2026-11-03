import { beforeEach, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ listTabs: vi.fn(), batchGet: vi.fn(), sheetsFetch: vi.fn(), daySummary: vi.fn() }));
vi.mock("./sheets.server", () => ({ ...m, rng: (tab: string, range: string) => `${tab}!${range}` }));
vi.mock("./admin.server", () => ({ daySummary: m.daySummary }));
import { closingReport } from "./closing.server";
beforeEach(() => {
  vi.resetAllMocks();
  m.listTabs.mockResolvedValue([{ title: "02/11/69" }, { title: "ตรวจยอดปิดรายวัน" }]);
  m.daySummary.mockResolvedValue({ tabs: ["02/11/69"], headers: [{ column: "U" }, { column: "AF" }], activeRows: [{ row: 2, values: ["A", "10.00"] }, { row: 3, values: ["B", "0"] }] });
});
const evidence = (day: string, message: string, time: string, value: string, state = "read", account = "A") => [day, "group", message, "file", time, account, "KKP", "1234", value, state, ""];
it("selects evidence only for that day and latest send time, not completion order", async () => {
  m.batchGet.mockResolvedValue([[
    evidence("02/11/69", "11", "2026-11-02T20:00:00Z", "10"),
    evidence("02/11/69", "10", "2026-11-02T19:00:00Z", "99"),
    evidence("01/11/69", "12", "2026-11-03T20:00:00Z", "99"),
  ]]);
  const report = await closingReport("02/11/69");
  expect(report.rows[0]).toMatchObject({ status: "matched", difference: 0 });
  expect(report.rows[1]?.status).toBe("pending");
  expect(m.sheetsFetch).not.toHaveBeenCalled();
});
it("new unreadable result replaces green and unknown account remains visible", async () => {
  m.batchGet.mockResolvedValue([[
    evidence("02/11/69", "11", "2026-11-02T20:00:00Z", "10"),
    evidence("02/11/69", "12", "2026-11-02T21:00:00Z", "", "unreadable"),
    evidence("", "13", "2026-11-02T22:00:00Z", "", "unreadable", ""),
  ]]);
  const report = await closingReport("02/11/69");
  expect(report.rows[0]?.status).toBe("unreadable"); expect(report.unmatched).toHaveLength(1);
});
it("recomputes against the current sheet, preserving formula errors and legacy date identity", async () => {
  m.batchGet.mockResolvedValue([[evidence("021169", "11", "2026-11-02T20:00:00Z", "10")]]);
  m.daySummary.mockResolvedValue({ tabs: ["02/11/69"], headers: [{ column: "U" }, { column: "AF" }], activeRows: [{ row: 2, values: ["A", "#REF!"] }] });
  const report = await closingReport("021169");
  expect(m.daySummary).toHaveBeenCalledWith("02/11/69"); expect(report.rows[0]?.status).toBe("unreadable");
});
