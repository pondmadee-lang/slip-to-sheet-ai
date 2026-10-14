import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const A = () => import("./admin.server");
const Acc = z.object({ person: z.string().trim().min(1).max(80), bank: z.enum(["KBANK", "SCB", "KTB"]), number: z.string().max(20).regex(/^[\d-\s]*$/) });

export const addAccount = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => Acc.extend({ code: z.string().regex(/^\d{4}$|^$/).optional() }).parse(d))
  .handler(async ({ data }) => (await A()).addAccount(data));

export const updateAccount = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => Acc.extend({ oldName: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }) => (await A()).renameAccount(data.oldName, data));

export const deleteAccount = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) => z.object({ name: z.string().min(1).max(200) }).parse(d))
  .handler(async ({ data }) => (await A()).deleteAccount(data.name));

export const getMonthly = createServerFn({ method: "GET" })
  .inputValidator((d: unknown) => z.object({ month: z.string().regex(/^\d{4}$|^$/) }).parse(d))
  .handler(async ({ data }) => (await A()).monthly(data.month));

export const scanFormulas = createServerFn({ method: "GET" }).handler(async () => (await A()).scanFormulas());

export const fixFormulas = createServerFn({ method: "POST" })
  .inputValidator((d: unknown) =>
    z.object({ fixes: z.array(z.object({ tab: z.string().max(60), cell: z.string().regex(/^[A-Z]{1,3}\d+$/), formula: z.string().startsWith("=").max(5000) })).max(500),
      clears: z.array(z.object({ tab: z.string().max(60), cell: z.string().regex(/^[A-Z]{1,3}\d+$/) })).max(2000).default([]),
    }).refine((v) => v.fixes.length + v.clears.length > 0).parse(d))
  .handler(async ({ data }) => (await A()).fixFormulas(data.fixes, data.clears));
