import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUnlocked } from "./gate.functions";

export const getReceivedAudit = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((data: unknown) => z.object({ from: z.iso.date(), to: z.iso.date() }).refine((r) => r.from <= r.to, "วันเริ่มต้องไม่เกินวันสิ้นสุด").parse(data))
  .handler(async ({ data }) => (await import("./received-audit.server")).receivedAudit(data.from, data.to));