import { accountMutationSnapshotSchema } from "./account-mutation-snapshot";
import { transactionRef } from "./transaction-snapshot";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUnlocked } from "./gate.functions";
import { pushInput } from "./bo-push";
import { accountInput as Acc, accountEditInput } from "./account-input";
import { restoreClosedInput, deactivateAccountInput } from "./account-input";

const A = () => import("./admin.server");
export const updateAccountTotals = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({
    tab: z.string().min(1).max(20), row: z.number().int().min(2).max(534), name: z.string().min(1).max(200),
    expectDeposit: z.string().max(100), expectWithdraw: z.string().max(100),
    deposit: z.number().finite().min(0).max(1_000_000_000), withdraw: z.number().finite().min(0).max(1_000_000_000),
  }).parse(d))
  .handler(async ({ data }) => (await import("./account-totals.server")).updateAccountTotals(data));
export const deactivateAccount = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => deactivateAccountInput.parse(d))
  .handler(async ({ data }) => (await import("./deactivate-account.server")).deactivateAccount(data));
export const restoreClosedAccount = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => restoreClosedInput.parse(d))
  .handler(async ({ data }) => (await import("./restore-closed.server")).restoreClosedAccount(data));
export const importAccountLimits = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({ entries: z.array(z.object({ bank: z.string().trim().min(1).max(20), number: z.string().regex(/^\d{6,20}$/), units: z.number().finite().positive().max(100_000), displayName: z.string().trim().min(1).max(200) })).min(1).max(500) }).parse(d))
  .handler(async ({ data }) => (await import("./account-limits.server")).importAccountLimits(data.entries));

export const addAccount = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => Acc.extend({ code: z.string().regex(/^\d{4}$|^$/).optional() }).parse(d))
  .handler(async ({ data }) => (await A()).addAccount(data));

export const updateAccount = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => accountEditInput.parse(d))
  .handler(async ({ data }) => (await import("./account-edit.server")).editAccount(data));

export const deleteAccount = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({ name: z.string().min(1).max(200), snapshot: accountMutationSnapshotSchema }).parse(d))
  .handler(async ({ data }) => (await import("./account-mutations.server")).deleteAccountSafely(data.name, data.snapshot));

export const getMonthly = createServerFn({ method: "GET" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({ month: z.string().regex(/^\d{4}$|^$/) }).parse(d))
  .handler(async ({ data }) => (await A()).monthly(data.month));

export const scanFormulas = createServerFn({ method: "GET" }).middleware([requireUnlocked]).handler(async () => (await A()).scanFormulas());

export const fixFormulas = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) =>
    z.object({ fixes: z.array(z.object({ tab: z.string().max(60), cell: z.string().regex(/^[A-Z]{1,3}\d+$/), formula: z.string().startsWith("=").max(5000) })).max(500),
      clears: z.array(z.object({ tab: z.string().max(60), cell: z.string().regex(/^[A-Z]{1,3}\d+$/) })).max(2000).default([]),
    }).refine((v) => v.fixes.length + v.clears.length > 0).parse(d))
  .handler(async ({ data }) => (await A()).fixFormulas(data.fixes, data.clears));

export const updateTx = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({
    ...transactionRef, kind: z.enum(["transfer", "withdraw"]),
    from: z.string().min(1).max(200), to: z.string().max(200).optional(),
    amount: z.number().positive().max(100_000_000), fee: z.number().min(0).max(100_000).optional(),
    time: z.string().regex(/^\d{2}:\d{2}$|^$/), author: z.string().min(1).max(60),
  }).parse(d))
  .handler(async ({ data }) => (await A()).updateTx(data));

export const deleteTx = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object(transactionRef).parse(d))
  .handler(async ({ data }) => (await A()).deleteTx(data.row, data.tab, data.expect));

export const carryForward = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({ tab: z.string().max(20).optional() }).parse(d ?? {}))
  .handler(async ({ data }) => (await A()).carryForward(data.tab));

export const clearCarry = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({ tab: z.string().max(20).optional() }).parse(d ?? {}))
  .handler(async ({ data }) => (await A()).clearCarry(data.tab));

export const pushDirectImport = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => {
    const parsed = pushInput.safeParse(d);
    if (!parsed.success) throw new Error("ข้อมูลจากหน้าเว็บไม่ถูกต้อง — กดบุ๊กมาร์กอีกครั้ง");
    return parsed.data;
  })
  .handler(async ({ data }) => (await import("./bo-push.server")).pushDirectImport(data.kind, data.payload));

export const writeDepWd = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({
    kind: z.enum(["deposit", "withdraw"]),
    tab: z.string().max(20).optional(),
    matchedOnly: z.boolean().optional(),
    totals: z.array(z.object({ name: z.string().min(1).max(200), amount: z.number().min(0).max(1_000_000_000) })).max(600),
  }).parse(d))
  .handler(async ({ data }) => (await A()).writeDepWd(data.kind, data.totals, data.tab, data.matchedOnly));
export const addNextDay = createServerFn({ method: "POST" }).middleware([requireUnlocked]).handler(async () => (await A()).addNextDay());
export const getDaySummary = createServerFn({ method: "GET" }).middleware([requireUnlocked])
  .inputValidator((d: { tab: string }) => ({ tab: String(d?.tab ?? "").slice(0, 20) }))
  .handler(async ({ data }) => (await A()).daySummary(data.tab));

export const clearDepWd = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({ kind: z.enum(["deposit", "withdraw", "both"]), tab: z.string().min(1).max(20) }).parse(d))
  .handler(async ({ data }) => (await A()).clearDepWd(data.kind, data.tab));

export const findMissingSlips = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({ tab: z.string().max(20).optional() }).parse(d ?? {}))
  .handler(async ({ data }) => (await import("./ledger.server")).findMissing(data.tab));

export const repostSlip = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({ tab: z.string().min(1).max(20), msgId: z.string().min(1).max(40), chatId: z.string().max(40).optional(), from: z.string().max(200).optional(), to: z.string().max(200).optional() }).parse(d))
  .handler(async ({ data }) => (await import("./worker-client.server")).repostOnWorker(data));

export const writeFloatingImport = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({ tab: z.string().min(1).max(20), total: z.number().min(0).max(100_000_000), count: z.number().int().min(0).max(100_000), kind: z.enum(["floating", "creditCut"]).optional() }).parse(d))
  .handler(async ({ data }) => (await import("./ledger.server")).writeFloatingImport(data));

export const addCrossDayPending = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({ tab: z.string().min(1).max(20), author: z.string().max(100), items: z.array(z.object({ xferDay: z.iso.date(), doneDay: z.iso.date().optional(), xferTime: z.string().regex(/^\d{2}:\d{2}$/).optional(), doneTime: z.string().regex(/^\d{2}:\d{2}$/).optional(), amount: z.number().positive().max(100_000_000), name: z.string().max(200), ref: z.string().max(100) })).max(200) }).parse(d))
  .handler(async ({ data }) => (await import("./ledger.server")).addCrossDayPending(data));

