import { createServerFn } from "@tanstack/react-start";
import { requireUnlocked } from "./gate.functions";
import { ccpayCsvImportInput, withdrawalInput, withdrawalStatusInput } from "./withdrawal";

export const startWithdrawalSync = createServerFn({ method: "POST" })
  .middleware([requireUnlocked])
  .inputValidator((input: unknown) => withdrawalInput.parse(input))
  .handler(async ({ data }) => (await import("./withdrawal.server")).startWithdrawal(data));

export const startCcpayCsvImport = createServerFn({ method: "POST" })
  .middleware([requireUnlocked])
  .inputValidator((input: unknown) => ccpayCsvImportInput.parse(input))
  .handler(async ({ data }) => (await import("./withdrawal.server")).startCcpayImport(data));

export const getWithdrawalSync = createServerFn({ method: "GET" })
  .middleware([requireUnlocked])
  .inputValidator((input: unknown) => withdrawalStatusInput.parse(input))
  .handler(async ({ data }) => (await import("./withdrawal.server")).readWithdrawal(data));