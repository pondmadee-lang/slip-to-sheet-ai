import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUnlocked } from "./gate.functions";

export const inspectBalanceBot = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .handler(async () => (await import("./worker-client.server")).balanceSetupOnWorker());
export const connectBalanceBot = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .handler(async () => (await import("./worker-client.server")).balanceSetupOnWorker(true));

export const getClosingReport = createServerFn({ method: "GET" }).middleware([requireUnlocked])
  .inputValidator((data: unknown) => z.object({ tab: z.string().max(20) }).parse(data))
  .handler(async ({ data }) => (await import("./closing.server")).closingReport(data.tab));
