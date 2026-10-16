import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUnlocked } from "./gate.functions";

const L = () => import("./ledger.server");

export const getDashboard = createServerFn({ method: "GET" }).middleware([requireUnlocked])
  .inputValidator((d: { tab?: string } | undefined) => ({ tab: String(d?.tab ?? "").slice(0, 20) }))
  .handler(async ({ data }) => {
  const ledger = await L();
  const [st, slips] = await Promise.all([ledger.loadState(data.tab), ledger.findMissing(data.tab)]);
  return { tabs: st.dated, realToday: (await import("./ledger")).tabNameFor(), today: st.today, hasToday: st.hasToday, source: st.source, accounts: st.accounts, transactions: st.transactions, slips };
});

export const runCommand = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({ command: z.string().max(100), author: z.string().min(1).max(60) }).parse(d))
  .handler(async ({ data }) => (await L()).executeCommand(data.command, data.author));

export const saveMapping = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({ name: z.string().min(1).max(200), code: z.string().regex(/^\d{4}$|^$/) }).parse(d))
  .handler(async ({ data }) => {
    const s = await import("./sheets.server");
    const tab = "Slip Account Mapping";
    const [rows = []] = await s.batchGet([s.rng(tab, "A2:B400")]);
    let idx = rows.findIndex((r) => (r[1] ?? "").trim() === data.name);
    if (idx < 0) idx = rows.length;
    await s.sheetsFetch(`/values/${s.rng(tab, `A${idx + 2}:B${idx + 2}`)}?valueInputOption=RAW`, {
      method: "PUT",
      body: JSON.stringify({ values: [[data.code, data.code ? data.name : ""]] }),
    });
    return { ok: true };
  });
