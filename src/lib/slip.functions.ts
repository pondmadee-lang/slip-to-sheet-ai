import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const L = () => import("./ledger.server");

export const getDashboard = createServerFn({ method: "GET" }).handler(async () => {
  const st = await (await L()).loadState();
  return { today: st.today, hasToday: st.hasToday, source: st.source, accounts: st.accounts, transactions: st.transactions };
});

export const scanSlip = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ image: z.string().startsWith("data:image/").max(8_000_000) }).parse(d))
  .handler(async ({ data }) => (await L()).scanImage(data.image));

export const saveTransaction = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z.object({
      kind: z.enum(["transfer", "withdraw"]),
      from: z.string().min(1).max(200),
      to: z.string().max(200).optional(),
      amount: z.number().positive().max(100_000_000),
      fee: z.number().min(0).max(100_000).optional(),
      time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
      author: z.string().min(1).max(60),
      reference: z.string().max(80).optional(),
      slipBank: z.string().max(40).optional(),
    }).parse(d),
  )
  .handler(async ({ data }) => (await L()).save(data));

export const runCommand = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ command: z.string().max(100), author: z.string().min(1).max(60) }).parse(d))
  .handler(async ({ data }) => (await L()).executeCommand(data.command, data.author));

export const saveMapping = createServerFn({ method: "POST" })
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
