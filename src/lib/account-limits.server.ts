import * as s from "./sheets.server";
import {
  ACCOUNT_LIMITS_TAB,
  accountLimitKey,
  limitBaht,
  type AccountLimitInput,
} from "./account-limits";
import { normalizeBank } from "./ledger";

/** Global account metadata, kept out of daily balance/formula cells. */
export async function importAccountLimits(entries: AccountLimitInput[]) {
  if (!entries.length) throw new Error("ไม่มีวงเงินที่ระบุในวงเล็บ");
  return s.serialize(async () => {
    const tabs = await s.listTabs();
    const [master = []] = await s.batchGet([s.rng("ต้นฉบับ", "U2:V534")], true);
    const allowed = new Map<string, string>();
    for (const row of master) {
      const number = (row[0] ?? "").match(/(\d{6,20})\s*$/)?.[1];
      if (number) allowed.set(accountLimitKey(row[1] ?? "", number), row[0]!);
    }
    const unique = new Map<string, AccountLimitInput>();
    for (const item of entries) {
      const key = accountLimitKey(item.bank, item.number);
      if (!allowed.has(key))
        throw new Error(
          `ไม่พบบัญชีในตารางเทพ: ${item.displayName} ${normalizeBank(item.bank)} …${item.number.slice(-4)}`,
        );
      if (unique.has(key) && unique.get(key)!.units !== item.units)
        throw new Error("เลขบัญชีเดียวกันมีวงเงินขัดแย้งกัน");
      unique.set(key, item);
    }
    const plans = [...unique].map(([key, item]) => {
      const values = [
        normalizeBank(item.bank),
        item.number,
        item.units,
        limitBaht(item.units),
        allowed.get(key)!,
        item.displayName,
        new Date().toISOString(),
      ];
      return { key, values };
    });
    const write = (row: number, values: (string | number)[]) =>
      s.sheetsFetch("/values:batchUpdate", {
        method: "POST",
        body: JSON.stringify({
          valueInputOption: "RAW",
          data: [{ range: `'${ACCOUNT_LIMITS_TAB}'!A${row}:G${row}`, values: [values] }],
        }),
      });
    if (!tabs.some((t) => t.title === ACCOUNT_LIMITS_TAB)) {
      // Creation and initial data are one atomic request: no shared append rows exist yet.
      const sheetId = (crypto.getRandomValues(new Uint32Array(1))[0]! % 2_000_000_000) + 1;
      const rows = [
        [
          "ธนาคาร",
          "เลขบัญชี",
          "วงเงิน (หมื่นบาท)",
          "วงเงิน (บาท)",
          "ชื่อบัญชี",
          "ชื่อเต็ม",
          "อัปเดตเมื่อ",
        ],
        ...plans.map((p) => p.values),
      ];
      await s.sheetsFetch(":batchUpdate", {
        method: "POST",
        body: JSON.stringify({
          requests: [
            {
              addSheet: {
                properties: {
                  sheetId,
                  title: ACCOUNT_LIMITS_TAB,
                  gridProperties: { rowCount: 1000, columnCount: 7, frozenRowCount: 1 },
                },
              },
            },
            {
              updateCells: {
                range: {
                  sheetId,
                  startRowIndex: 0,
                  endRowIndex: rows.length,
                  startColumnIndex: 0,
                  endColumnIndex: 7,
                },
                rows: rows.map((row) => ({
                  values: row.map((v) => ({
                    userEnteredValue:
                      typeof v === "number" ? { numberValue: v } : { stringValue: v },
                  })),
                })),
                fields: "userEnteredValue",
              },
            },
          ],
        }),
      });
    } else {
      const [stored = []] = await s.batchGet([s.rng(ACCOUNT_LIMITS_TAB, "A2:G1000")], true);
      const index = new Map<string, number>();
      stored.forEach((row, i) => {
        if (!row[0] || !row[1]) return;
        const key = accountLimitKey(row[0], row[1]);
        if (index.has(key)) throw new Error("พบเลขบัญชีซ้ำในแท็บวงเงิน กรุณาตรวจสอบก่อนนำเข้า");
        index.set(key, i + 2);
      });
      const updates = plans.filter((p) => index.has(p.key));
      if (updates.length)
        await s.sheetsFetch("/values:batchUpdate", {
          method: "POST",
          body: JSON.stringify({
            valueInputOption: "RAW",
            data: updates.map((p) => ({
              range: `'${ACCOUNT_LIMITS_TAB}'!A${index.get(p.key)}:G${index.get(p.key)}`,
              values: [p.values],
            })),
          }),
        });
      let next = stored.length + 2;
      for (const p of plans.filter((p) => !index.has(p.key))) {
        if (next > 990) throw new Error("แท็บวงเงินบัญชีใกล้เต็ม");
        const row = await s.claimRow({
          tab: ACCOUNT_LIMITS_TAB,
          start: next,
          cols: "A#:G#",
          used: (r) => r.some(Boolean),
          write: (row) => write(row, p.values),
          mine: (r) =>
            accountLimitKey(r[0] ?? "", r[1] ?? "") === p.key &&
            Number(r[2]) === Number(p.values[2]),
        });
        next = row + 1;
      }
    }
    const [verify = []] = await s.batchGet([s.rng(ACCOUNT_LIMITS_TAB, "A2:D1000")], true);
    const checked = new Map(
      verify.filter((r) => r[0] && r[1]).map((r) => [accountLimitKey(r[0]!, r[1]!), r]),
    );
    if (
      plans.some((p) => {
        const r = checked.get(p.key);
        return (
          !r ||
          r[1] !== p.values[1] ||
          Number(String(r[2]).replace(/,/g, "")) !== p.values[2] ||
          Number(String(r[3]).replace(/,/g, "")) !== p.values[3]
        );
      })
    )
      throw new Error("วงเงินเปลี่ยนระหว่างบันทึก กรุณาตรวจสอบและนำเข้าใหม่");
    return { imported: plans.length };
  });
}
