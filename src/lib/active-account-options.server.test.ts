import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("./sheets.server", () => ({
  listTabs: vi.fn(),
  sheetsFetch: vi.fn(),
  batchGet: vi.fn(),
  rng: (t: string, r: string) => `${t}!${r}`,
}));
import * as s from "./sheets.server";
import { prepareActiveOptions } from "./active-account-options.server";
import { activeAccountFormula, specialAccountFormula } from "./active-account-options";
const tabs = [
  { title: "ต้นฉบับ", sheetId: 1 },
  { title: "บัญชีปิดใช้งาน", sheetId: 2 },
];
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(s.listTabs).mockResolvedValue(tabs);
  vi.mocked(s.sheetsFetch).mockResolvedValue({ properties: { timeZone: "Asia/Bangkok" } });
  vi.mocked(s.batchGet).mockResolvedValue([[], []]);
});
describe("safe helper installation preflight", () => {
  it("only prepares edits, no mutation, when reserved columns are blank", async () => {
    expect(await prepareActiveOptions([tabs[0]!])).toHaveLength(5);
    expect(vi.mocked(s.sheetsFetch).mock.calls.every((c) => !c[1])).toBe(true);
  });
  it("refuses missing registry and wrong timezone", async () => {
    vi.mocked(s.listTabs).mockResolvedValue([tabs[0]!]);
    await expect(prepareActiveOptions([tabs[0]!])).rejects.toThrow();
    vi.mocked(s.listTabs).mockResolvedValue(tabs);
    vi.mocked(s.sheetsFetch).mockResolvedValue({ properties: { timeZone: "UTC" } });
    await expect(prepareActiveOptions([tabs[0]!])).rejects.toThrow();
  });
  it("refuses occupied helper root and lower cells", async () => {
    for (const cells of [
      [["", "user"]],
      [
        ["", ""],
        ["", "user"],
      ],
      [["user", ""]],
    ]) {
      vi.mocked(s.batchGet).mockImplementation(async (_ranges, _fresh, render) =>
        render === "FORMULA" ? [cells] : [[]],
      );
      await expect(prepareActiveOptions([tabs[0]!])).rejects.toThrow();
    }
  });
  it("checks closure dates as displayed text so a date-formatted cell is not a serial", async () => {
    vi.mocked(s.batchGet).mockImplementation(async (ranges, _fresh, render) => {
      if (ranges.join(" ").includes("บัญชีปิดใช้งาน")) {
        if (render === "FORMULA")
          return [[["อรุณ ดวงจันทร์", "KBANK", "2363392000", "92.39", "25507", "อรุณ K+", ""]]];
        return [[["อรุณ ดวงจันทร์", "KBANK", "2363392000", "92.39", "31/10/69", "อรุณ K+", ""]]];
      }
      return [[[specialAccountFormula, activeAccountFormula("template")]]];
    });
    await expect(prepareActiveOptions([tabs[0]!])).resolves.toHaveLength(5);
  });
  it("accepts owned spills and fails closed for invalid registry", async () => {
    vi.mocked(s.batchGet).mockImplementation(async (_ranges, _fresh, render) =>
      render === "FORMULA"
        ? [
            [
              [specialAccountFormula, activeAccountFormula("template")],
              ["other spill", "spill"],
            ],
          ]
        : [[]],
    );
    await expect(prepareActiveOptions([tabs[0]!])).resolves.toHaveLength(5);
    vi.mocked(s.batchGet).mockResolvedValue([[["bad"]], []]);
    await expect(prepareActiveOptions([tabs[0]!])).rejects.toThrow();
  });
});
