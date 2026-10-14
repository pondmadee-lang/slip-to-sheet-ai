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
    }).parse(d),
  )
  .handler(async ({ data }) => (await L()).save(data));

export const runCommand = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ command: z.string().max(100), author: z.string().min(1).max(60) }).parse(d))
  .handler(async ({ data }) => (await L()).executeCommand(data.command, data.author));
