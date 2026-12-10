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

/** The runner certainly did not start a job, so retrying is safe once the cause is fixed. */
class NotStarted extends Error {}

// Runner replies with these before creating a job; 5xx gateway codes mean the tunnel never reached it.
const NOT_STARTED_STATUS: Record<number, string> = {
  400: "runner ปฏิเสธคำขอ อาจเป็น runner รุ่นเก่าที่ยังไม่รองรับไฟล์ CSV — อัปเดตโฟลเดอร์ดึงรายการแล้วเปิด runner ใหม่",
  401: "รหัสลับของ runner ไม่ตรงกับเว็บ (WITHDRAWAL_RUNNER_SECRET) — ตั้งให้ตรงกันแล้วเปิด runner ใหม่",
  404: "ไม่พบ runner ที่ปลายทาง tunnel — ตรวจว่า tunnel ชี้ไปที่ runner (พอร์ต 4319)",
  409: "runner กำลังทำงานอื่นอยู่ — รอให้งานเดิมเสร็จ แล้วค่อยนำเข้าใหม่",
  413: "ไฟล์ใหญ่เกินที่ runner รับได้",
  415: "runner ปฏิเสธรูปแบบคำขอ — อัปเดตโฟลเดอร์ดึงรายการแล้วเปิด runner ใหม่",
  502: "tunnel ติดต่อ runner ไม่ได้ — เปิด npm.cmd run runner ในโฟลเดอร์ดึงรายการ แล้วลองใหม่",
  503: "tunnel ติดต่อ runner ไม่ได้ — เปิด npm.cmd run runner ในโฟลเดอร์ดึงรายการ แล้วลองใหม่",
  530: "tunnel ปิดอยู่ — เปิดเครื่องและ tunnel ของ runner แล้วลองใหม่",
};
const UNREACHABLE = /^(ENOTFOUND|EAI_AGAIN|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ERR_TLS_CERT_ALTNAME_INVALID|CERT_|UNABLE_TO_|DEPTH_ZERO_|SELF_SIGNED_)/;

function errorCode(error: unknown): string {
  for (let e = error, i = 0; e && typeof e === "object" && i < 4; e = (e as { cause?: unknown }).cause, i++) {
    const code = (e as { code?: unknown }).code;
    if (typeof code === "string" && /^[A-Z0-9_]{3,40}$/.test(code)) return code;
  }
  return "unknown";
}

async function request(path: string, start?: { day: string; kind: "both" } | { day: string; kind: "withdraw"; csv: string }): Promise<unknown> {
  let target: ReturnType<typeof config>;
  try { target = config(); }
  catch (error) { throw new NotStarted((error as Error).message); }
  const { origin, secret } = target;
  const phase = start ? "start" : "status";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  let response: Response;
  try {
    response = await fetch(`${origin}${path}`, {
      method: start ? "POST" : "GET", redirect: "error", signal: controller.signal,
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      ...(start ? { body: JSON.stringify(start) } : {}),
      cache: "no-store",
    });
  } catch (error) {
    // Only categories are logged: never the URL, headers or body.
    const code = controller.signal.aborted ? "timeout" : errorCode(error);
    console.warn(`[withdrawal] runner ${phase} request failed: ${code}`);
    if (start && UNREACHABLE.test(code)) throw new NotStarted("เชื่อมต่อ tunnel ของ runner ไม่ได้ — ตรวจว่าเครื่อง, runner และ tunnel เปิดอยู่ แล้วลองใหม่");
    throw new Error(start ? WITHDRAWAL_UNCERTAIN : `เชื่อมต่อ runner ไม่ได้ระหว่างรอผล — ${WITHDRAWAL_UNCERTAIN}`);
  } finally { clearTimeout(timeout); }
  if (start?.kind === "withdraw" && response.status === 422) return invalidCsv;
  if (!response.ok) {
    console.warn(`[withdrawal] runner ${phase} returned HTTP ${response.status}`);
    const reason = NOT_STARTED_STATUS[response.status];
    if (start && reason) throw new NotStarted(reason);
    if (!start && response.status === 404) throw new Error(`runner ไม่พบงานนี้ (runner อาจถูกปิดหรือเปิดใหม่) ตรวจ .logs/latest.json และคอลัมน์ AE — ${WITHDRAWAL_UNCERTAIN}`);
    throw new Error(WITHDRAWAL_UNCERTAIN);
  }
  try { return await response.json(); }
  catch { throw new Error(WITHDRAWAL_UNCERTAIN); }
}

export async function startWithdrawal(input: unknown) {
  const { tab } = withdrawalInput.parse(input);
  const day = withdrawalDay(tab);
  let raw: unknown;
  try { raw = await request("/jobs", { day, kind: "both" }); }
  catch (error) { throw error instanceof NotStarted ? new Error(error.message) : error; }
  const parsed = withdrawalStarted.safeParse(raw);
  if (!parsed.success || parsed.data.day !== day || parsed.data.kind !== "both") throw new Error(WITHDRAWAL_UNCERTAIN);
  return parsed.data;
}

export async function startCcpayImport(input: unknown) {
  const { tab, csv } = ccpayCsvImportInput.parse(input);
  const day = withdrawalDay(tab);
  let raw: unknown;
  try { raw = await request("/jobs", { day, kind: "withdraw", csv }); }
  catch (error) {
    if (error instanceof NotStarted) return { status: "not-started" as const, reason: `${error.message} · ยังไม่ได้เขียนชีต` };
    throw error;
  }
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