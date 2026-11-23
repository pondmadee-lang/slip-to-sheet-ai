import { ccpayCsvImportInput, withdrawalDay, withdrawalInput, withdrawalStatusInput, withdrawalJob, withdrawalStarted, WITHDRAWAL_UNCERTAIN } from "./withdrawal";

const invalidCsv = Symbol("invalid CCPay CSV");

function config() {
  try {
    const raw = process.env["WITHDRAWAL_RUNNER_URL"] ?? "";
    const url = new URL(raw);
    const secret = process.env["WITHDRAWAL_RUNNER_SECRET"] ?? "";
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash ||
      !/^https:\/\/[^/?#]+\/?$/.test(raw) || secret.trim().length < 32 || /[\r\n]/.test(secret)) throw new Error();
    return { origin: url.origin, secret };
  } catch { throw new Error("ยังไม่ได้ตั้งค่าการเชื่อมต่อ withdrawal runner อย่างถูกต้อง"); }
}

async function request(path: string, start?: { day: string; kind: "both" } | { day: string; kind: "withdraw"; csv: string }): Promise<unknown> {
  const { origin, secret } = config();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(`${origin}${path}`, {
      method: start ? "POST" : "GET", redirect: "error", signal: controller.signal,
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      ...(start ? { body: JSON.stringify(start) } : {}),
      cache: "no-store",
    });
    if (start?.kind === "withdraw" && response.status === 422) return invalidCsv;
    if (!response.ok) throw new Error();
    return await response.json();
  } catch { throw new Error(WITHDRAWAL_UNCERTAIN); }
  finally { clearTimeout(timeout); }
}

export async function startWithdrawal(input: unknown) {
  const { tab } = withdrawalInput.parse(input);
  const day = withdrawalDay(tab);
  const raw = await request("/jobs", { day, kind: "both" });
  const parsed = withdrawalStarted.safeParse(raw);
  if (!parsed.success || parsed.data.day !== day || parsed.data.kind !== "both") throw new Error(WITHDRAWAL_UNCERTAIN);
  return parsed.data;
}

export async function startCcpayImport(input: unknown) {
  const { tab, csv } = ccpayCsvImportInput.parse(input);
  const day = withdrawalDay(tab);
  const raw = await request("/jobs", { day, kind: "withdraw", csv });
  if (raw === invalidCsv) return { status: "invalid-csv" as const };
  const parsed = withdrawalStarted.safeParse(raw);
  if (!parsed.success || parsed.data.day !== day || parsed.data.kind !== "withdraw") throw new Error(WITHDRAWAL_UNCERTAIN);
  return parsed.data;
}

export async function readWithdrawal(input: unknown) {
  const { tab, id } = withdrawalStatusInput.parse(input);
  const day = withdrawalDay(tab);
  const raw = await request(`/jobs/${id}`);
  const parsed = withdrawalJob.safeParse(raw);
  if (!parsed.success || parsed.data.id !== id || parsed.data.day !== day) throw new Error(WITHDRAWAL_UNCERTAIN);
  const job = parsed.data;
  if (job.status === "success" || job.status === "partial") {
    try {
      const result = "withdrawal" in job.result ? job.result : null;
      const tabNames = result ? [result.tabName, result.withdrawal.tabName] : [job.result.tabName];
      if (tabNames.some((tabName) => withdrawalDay(tabName) !== day)) throw new Error();
    } catch { throw new Error(WITHDRAWAL_UNCERTAIN); }
  }
  return job;
}