import { beforeEach, expect, it, vi } from "vitest";

const sheet = vi.hoisted(() => ({ u: [] as string[], ae: [] as (string | number)[], writes: [] as unknown[], tabs: ["23/11/69"] }));
vi.mock("./sheets.server", () => ({
  serialize: (fn: () => Promise<unknown>) => fn(),
  listTabs: async () => sheet.tabs.map((title) => ({ title, sheetId: 1 })),
  rng: (tab: string, r: string) => `${tab}!${r}`,
  batchGet: async () => [sheet.u.map((v) => [v]), sheet.ae.map((v) => [v])],
  sheetsFetch: async (_path: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    sheet.writes.push(body);
    for (const d of body.data) sheet.ae[Number(/AE(\d+)$/.exec(d.range)![1]) - 1] = d.values[0][0];
  },
}));
import { importCcpayCsv } from "./ccpay-import.server";

const header = "บัญชี,เลขบัญชี,ธนาคาร,ประเภท,ยอดต้นวัน,ลูกค้าฝาก,ฝากผ่าน GW,แอดมินเติม,บอทโอน,บอทโอนเศษ,แอดมินถอน,ค่าธรรมเนียม,ค่าธรรมเนียมธนาคาร,ยอดปลายวัน,ยอดในระบบตอนนี้";
const number = (i: number) => String(1123456700 + i);
const csv = ['"สรุปวัน","2026-11-23"', "", "ยอดรายบัญชีของเรา", header,
  ...Array.from({ length: 28 }, (_, i) => `ทดสอบ${i},${number(i)},BBL,ถอน,0,0,0,0,100.5,0,0,0,0,0,0`), "", "end,1"].join("\n");

beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date("2026-11-24T08:00:00+07:00"));
  sheet.u = ["ชื่อบัญชี", ...Array.from({ length: 28 }, (_, i) => `ทดสอบ${i} BBL ${number(i)}`)];
  sheet.ae = ["รายการถอน", -100.5, ...Array(27).fill("")];
  sheet.writes = [];
});

it("writes only changed AE cells as negative RAW numbers, verifies, and repeats as a no-op", async () => {
  await expect(importCcpayCsv({ tab: "23/11/69", csv })).resolves.toEqual({ status: "success", tab: "23/11/69", matchedAccounts: 28, changedAccounts: 27, totalAmount: 2814 });
  expect(sheet.writes).toHaveLength(1);
  expect(sheet.writes[0]).toMatchObject({ valueInputOption: "RAW", data: expect.arrayContaining([{ range: "'23/11/69'!AE3", values: [[-100.5]] }]) });
  expect(JSON.stringify(sheet.writes)).not.toMatch(/AE2"|![A-Z]{1,2}(?<!AE)\d/);
  await expect(importCcpayCsv({ tab: "23/11/69", csv })).resolves.toMatchObject({ changedAccounts: 0 });
  expect(sheet.writes).toHaveLength(1);
});

it("rejects before writing when the tab is missing or an account does not match", async () => {
  sheet.tabs = [];
  await expect(importCcpayCsv({ tab: "23/11/69", csv })).resolves.toMatchObject({ status: "rejected", reason: expect.stringContaining("ยังไม่มีแท็บ") });
  sheet.tabs = ["23/11/69"];
  sheet.u[5] = `สมชาย BBL ${number(4)}`;
  await expect(importCcpayCsv({ tab: "23/11/69", csv })).resolves.toMatchObject({ status: "rejected", reason: expect.stringMatching(/ชื่อไม่ตรง.*ยังไม่ได้เขียนชีต/) });
  expect(sheet.writes).toHaveLength(0);
});
