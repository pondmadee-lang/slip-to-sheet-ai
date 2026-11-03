import { timingSafeEqual } from "node:crypto";
import { readBalanceImage } from "./balance-ai.server";
import { captionBanks } from "./ledger";

/** Fail safe: live sheet writes require an explicit runtime opt-in. */
export const balanceTestMode = () => process.env["BALANCE_MODE"] !== "live";

/** Temporary authenticated diagnostics; no Sheets or Telegram dependencies. */
export async function handleBalanceImageTest(request: Request, openaiOnly = false) {
  const secret = process.env[openaiOnly ? "OPENAI_BALANCE_TEST_SECRET" : "BALANCE_TEST_SECRET"];
  if ((!openaiOnly && !balanceTestMode()) || !secret) return new Response("Not found", { status: 404 });
  const actual = Buffer.from(request.headers.get("Authorization") ?? ""), expected = Buffer.from(`Bearer ${secret}`);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return new Response("Unauthorized", { status: 401 });
  const mime = request.headers.get("Content-Type") ?? "";
  const hint = request.headers.get("X-Balance-Bank") || undefined;
  if (hint && (captionBanks(hint).length !== 1 || captionBanks(hint)[0] !== hint)) return new Response("Invalid bank", { status: 400 });
  if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) return new Response("Invalid image", { status: 400 });
  const reader = request.body?.getReader();
  if (!reader) return new Response("Invalid image", { status: 400 });
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 14_000_000) { await reader.cancel(); return new Response("Too large", { status: 413 }); }
    chunks.push(value);
  }
  try {
    const read = openaiOnly ? (await import("./balance-openai.server")).readOpenAIBalanceImage : readBalanceImage;
    const result = await read(`data:${mime};base64,${Buffer.concat(chunks).toString("base64")}`, hint);
    return Response.json({ testOnly: true, result }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ testOnly: true, error: "อ่านค่าไม่ได้" }, { status: 503 }); }
}
