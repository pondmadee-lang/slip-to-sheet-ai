import { transactionRef } from "./transaction-snapshot";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireUnlocked } from "./gate.functions";
import { pendingAmountSchema } from "./pending";

const L = () => import("./ledger.server");

export const getDashboard = createServerFn({ method: "GET" }).middleware([requireUnlocked])
  .inputValidator((d: { tab?: string } | undefined) => ({ tab: String(d?.tab ?? "").slice(0, 20) }))
  .handler(async ({ data }) => {
   const ledger = await L();
   const st = await ledger.loadState(data.tab);
   return { tabs: st.dated, realToday: (await import("./ledger")).tabNameFor(), today: st.today, hasToday: st.hasToday, source: st.source, accounts: st.accounts, closedAccounts: st.closedAccounts, transactions: st.transactions };
});

// Slip Log review is loaded on demand only (button click) to save Sheets read quota.
export const getSlipReview = createServerFn({ method: "GET" }).middleware([requireUnlocked])
  .inputValidator((d: { tab?: string } | undefined) => ({ tab: String(d?.tab ?? "").slice(0, 20) }))
  .handler(async ({ data }) => (await L()).findMissing(data.tab));

// Manual backlog drain: same retryUnreadSlips the webhook runs, REF-deduped inside repostSlip, so re-clicking never double-posts.
export const retryUnreadSlips = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .handler(async () => (await import("./worker-client.server")).retrySlipsOnWorker());

const rowRef = { tab: z.string().min(1).max(20), row: z.number().int().min(2).max(800), expect: z.object({ author: z.string().max(60), from: z.string().max(200), amount: z.number() }) };
export const listManual = createServerFn({ method: "GET" }).middleware([requireUnlocked])
  .inputValidator((d: { tab?: string } | undefined) => ({ tab: String(d?.tab ?? "").slice(0, 20) }))
  .handler(async ({ data }) => (await L()).listManual(data.tab || undefined));

export const editManual = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({
    ...transactionRef, kind: z.enum(["transfer", "withdraw"]), from: z.string().min(1).max(200), to: z.string().max(200).optional(),
    amount: z.number().positive().max(100_000_000), fee: z.number().min(0).max(100_000).optional(),
    time: z.string().regex(/^\d{2}:\d{2}$/), author: z.string().min(1).max(60),
  }).parse(d))
  .handler(async ({ data }) => (await L()).editManualTx(data));

export const deleteManual = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object(transactionRef).parse(d))
  .handler(async ({ data }) => (await L()).deleteManualTx(data.tab, data.row, data.expect));

export const editPendingRow = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({
    ...rowRef, author: z.string().trim().min(1).max(60), time: z.string().regex(/^\d{2}:\d{2}$/),
    account: z.string().min(1).max(200), type: z.string().max(40), detail: z.string().trim().min(1).max(200),
    amount: pendingAmountSchema,
  }).parse(d))
  .handler(async ({ data }) => (await L()).editPending(data));

export const deletePendingRow = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object(rowRef).parse(d))
  .handler(async ({ data }) => (await L()).deletePending(data.tab, data.row, data.expect));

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

export const saveManual = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({
    kind: z.enum(["transfer", "withdraw"]), from: z.string().min(1).max(200), to: z.string().max(200).optional(),
    amount: z.number().positive().max(100_000_000), fee: z.number().min(0).max(100_000).optional(),
    time: z.string().regex(/^\d{2}:\d{2}$/).optional(), author: z.string().min(1).max(60), tab: z.string().max(20).optional(),
  }).refine((v) => v.kind === "withdraw" || !!v.to, "เลือกบัญชีปลายทาง").parse(d))
  .handler(async ({ data: { tab, ...d } }) => (await L()).save(d, undefined, tab || undefined));

export const getPending = createServerFn({ method: "GET" }).middleware([requireUnlocked])
  .inputValidator((d: { tab?: string } | undefined) => ({ tab: String(d?.tab ?? "").slice(0, 20) }))
  .handler(async ({ data }) => (await L()).listPending(data.tab || undefined));

export const addPending = createServerFn({ method: "POST" }).middleware([requireUnlocked])
  .inputValidator((d: unknown) => z.object({
    author: z.string().trim().min(1).max(60), time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    account: z.string().min(1).max(200), type: z.string().max(40), detail: z.string().trim().min(1).max(200),
    amount: pendingAmountSchema, tab: z.string().max(20).optional(),
  }).parse(d))
  .handler(async ({ data }) => (await L()).addPending(data));

