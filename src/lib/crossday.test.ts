import { expect, test } from "vitest";
import { filterCrossDay, DEPOSIT_BOOKMARKLET } from "./backoffice";
test("cross-day", () => {
  const h = ["เวลาโอน", "เวลาเติม", "สถานะ", "ยอดโอนได้"];
  const r = filterCrossDay({ headers: h, rows: [["2026-10-17 23:58", "2026-10-18 00:02", "เติมเงินแล้ว", "600.11"], ["2026-10-18 10:00", "2026-10-18 10:01", "เติมเงินแล้ว", "50"]] }, "2026-10-18");
  expect(r).toMatchObject({ total: 600.11, count: 1, items: [{ xferDay: "2026-10-17", amount: 600.11 }] });
  expect(DEPOSIT_BOOKMARKLET).not.toContain("FILTER_CROSSDAY");
});

import { test as t2, expect as e2 } from "vitest";
t2("pulling the transfer day first catches a later completion (17 → 20)", () => {
  const h = ["เวลาโอน", "เวลาเติม", "สถานะ", "ยอดโอนได้"];
  const r = filterCrossDay({ headers: h, rows: [["2026-10-17 13:18", "2026-10-20 00:13", "เติมเงินแล้ว", "600.11"]] }, "2026-10-17");
  e2(r.items).toEqual([expect.objectContaining({ xferDay: "2026-10-17", doneDay: "2026-10-20", amount: 600.11 })]);
});
