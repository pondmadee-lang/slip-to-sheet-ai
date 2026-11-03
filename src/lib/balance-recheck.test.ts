import { expect, it } from "vitest";
import { selectBalanceRechecks } from "./balance-recheck";
it("selects unique photos only within the given time and group, preserving closing date", () => {
  const photo = { chat: "group", message: "1", file: "file", sentAt: "2026-11-03T17:00:00Z", day: "03/11/69" };
  const latest = { ...photo, file: "latest" };
  const rows = [photo, latest, { ...photo, message: "2", chat: "other" }, { ...photo, message: "3", sentAt: "2026-11-04T17:00:00Z" }];
  expect(selectBalanceRechecks(rows, new Date("2026-11-03T17:00:00Z"), new Date("2026-11-04T17:00:00Z"), "group")).toEqual([latest]);
});
it("rejects invalid ranges", () => {
  expect(() => selectBalanceRechecks([], new Date(1), new Date(1), "group")).toThrow();
});
