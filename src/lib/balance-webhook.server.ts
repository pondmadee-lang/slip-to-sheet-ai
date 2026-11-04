import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { balanceComparison, captionBanks, closingDate, dg, matchBalanceAccount } from "./ledger";
import { closingReport, logBalanceEvidence, readBalanceEvidence, type BalanceEvidence } from "./closing.server";
import { downloadAsDataUrl, telegramCall } from "./telegram.server";
import { readBalanceImage } from "./balance-ai.server";
import { balanceTestMode } from "./balance-test.server";

const updateSchema = z.object({ message: z.object({
  message_id: z.number().int().positive(), date: z.number().int().positive(), chat: z.object({ id: z.number().int() }),
  caption: z.string().max(4096).optional(),
  media_group_id: z.string().min(1).max(100).optional(),
  photo: z.array(z.object({ file_id: z.string().max(500) })).optional(),
  document: z.object({ file_id: z.string().max(500), mime_type: z.string().optional(), file_size: z.number().optional() }).optional(),
}).optional() });
const running = new Set<string>();
export type BalanceMessage = NonNullable<z.infer<typeof updateSchema>["message"]>;
export async function handleBalanceWebhook(request: Request, album?: (message: BalanceMessage) => Response) {
  const secret = process.env["BALANCE_TELEGRAM_WEBHOOK_SECRET"];
  const chat = process.env["BALANCE_TELEGRAM_CHAT_ID"];
  if (!secret || !chat || !process.env["BALANCE_TELEGRAM_BOT_TOKEN"]) return new Response("Not configured", { status: 503 });
  const actual = Buffer.from(request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? ""), expected = Buffer.from(secret);
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return new Response("Unauthorized", { status: 401 });
  // Acknowledge authenticated updates while the balance bot is disabled, without OCR or sheet writes.
  if (process.env["BALANCE_MODE"] === "disabled") return Response.json({ ok: true, disabled: true });
  const raw = await request.text();
  if (raw.length > 100_000) return new Response("Too large", { status: 413 });
  let update: z.infer<typeof updateSchema>;
  try { update = updateSchema.parse(JSON.parse(raw)); } catch { return new Response("Invalid update", { status: 400 }); }
  const msg = update.message;
  if (!msg || String(msg.chat.id) !== chat) return Response.json({ ok: true });
  const liveFrom = Date.parse(process.env["BALANCE_LIVE_FROM"] ?? "");
  if (!balanceTestMode() && Number.isFinite(liveFrom) && msg.date * 1000 < liveFrom)
    return Response.json({ ok: true, skipped: "before-live-activation" });
  const file = msg.photo?.at(-1)?.file_id ?? (msg.document?.mime_type?.startsWith("image/") ? msg.document.file_id : undefined);
  if (!file) return Response.json({ ok: true });
  if (msg.media_group_id) {
    return album ? album(msg) : new Response("Album coordinator unavailable", { status: 503 });
  }
  const message = String(msg.message_id), id = `${chat}:${message}`;
  if (running.has(id)) return new Response("Processing", { status: 503 });
  running.add(id);
  try {
    if (balanceTestMode()) {
      const day = closingDate(msg.caption ?? "", new Date(msg.date * 1000));
      let text = "🧪 ทดสอบเท่านั้น — ไม่บันทึกลงตารางเทพ\n";
      text += `วันที่ปิดยอด: ${day || "วันที่ไม่ถูกต้อง"}\n`;
      try {
        const banks = captionBanks(msg.caption ?? "");
        if (banks.length > 1) throw new Error("Conflicting bank labels");
        if ((msg.document?.file_size ?? 0) > 14_000_000) throw new Error("Too large");
        const result = await readBalanceImage(await downloadAsDataUrl(file, "balance"), banks[0]);
        if (banks[0]) text += `ธนาคารที่ผู้ส่งระบุ: ${banks[0]}\n`;
        text += `ธนาคาร: ${result.bank || "อ่านไม่ได้"}\nเลขบัญชี: ${result.account || "อ่านไม่ได้"}\nยอดคงเหลือ: ${result.balance === null ? "อ่านไม่ได้" : result.balance.toFixed(2)}\n`;
        text += result.is_balance && result.certain ? "อ่านข้อมูลได้ — ยังไม่เทียบกับชีต" : "🟡 ข้อมูลยังไม่ชัดเจน ต้องตรวจสอบ";
      } catch { text += "🟡 อ่านค่าไม่ได้ กรุณาส่งรูปใหม่ให้ชัดเจน"; }
      await telegramCall("sendMessage", { chat_id: chat, text, reply_parameters: { message_id: msg.message_id } }, "balance").catch(() => {});
      return Response.json({ ok: true, testOnly: true });
    }
    const previous = (await readBalanceEvidence(true)).find((e) => e.chat === chat && e.message === message);
    if (previous && previous.state !== "received") return Response.json({ ok: true });
    const day = closingDate(msg.caption ?? "", new Date(msg.date * 1000)) ?? "";
    let e: BalanceEvidence = { day, chat, message, file, sentAt: new Date(msg.date * 1000).toISOString(), account: "", bank: "", printed: "", balance: null, state: "received", note: "" };
    await logBalanceEvidence(e);
    if (!day) e = { ...e, state: "unreadable", note: "วันที่ในคำบรรยายไม่ถูกต้องหรือมีหลายวัน กรุณาระบุวันเดียว เช่น ปิดยอด 02/11/69 แล้วส่งรูปใหม่" };
    else {
      const report = await closingReport(day);
      if (!report.tabs.some((t) => dg(t) === dg(day))) e = { ...e, state: "unreadable", note: "ยังไม่มีชีตของวันที่ระบุ กรุณาตรวจวันที่แล้วส่งรูปใหม่" };
      else {
        try {
          const banks = captionBanks(msg.caption ?? "");
          if (banks.length !== 1) throw new Error("Specify one bank");
          if ((msg.document?.file_size ?? 0) > 14_000_000) throw new Error("Too large");
          const result = await readBalanceImage(await downloadAsDataUrl(file, "balance"), banks[0]);
          const account = matchBalanceAccount(result.bank, result.account, report.rows.map((r) => ({ name: r.values[0]!, bank: r.values[1]!, number: r.values[0]?.match(/(\d{6,20})\s*$/)?.[1] ?? "" })));
          const readable = result.is_balance && result.certain && result.balance !== null && account !== null;
          e = { ...e, account: account?.name ?? "", bank: result.bank ?? "", printed: result.account ?? "", balance: result.balance, state: readable ? "read" : "unreadable", note: readable ? "" : "อ่านค่าไม่ได้ หรือระบุบัญชี/ยอดคงเหลือไม่ชัดเจน กรุณาส่งรูปใหม่" };
        } catch { e = { ...e, state: "unreadable", note: "อ่านค่าไม่ได้ กรุณาส่งรูปชัดเจนพร้อมระบุธนาคารเดียว เช่น SCB" }; }
      }
    }
    await logBalanceEvidence(e);
    const current = e.account ? await closingReport(day) : null;
    const net = current?.rows.find((r) => r.values[0] === e.account)?.values[current.headers.findIndex((h) => h.column === "AF")] ?? "";
    const result = balanceComparison(net, e.state === "read" ? e.balance : null);
    const status = e.state !== "read" ? "🟡 อ่านค่าไม่ได้" : result?.status === "matched" ? "🟢 ตรง" : result?.status === "mismatched" ? "🔴 ไม่ตรง" : "🟡 ตรวจยอดในชีตไม่ได้";
    const text = `${status}\nวันที่ปิดยอด: ${day || "ยังไม่ระบุ"}\n${e.account || "ยังระบุบัญชีไม่ได้"}${e.state === "read" ? `\nยอดธนาคาร: ${e.balance?.toFixed(2)}\nยอดสุทธิในชีต: ${net || "อ่านไม่ได้"}\nส่วนต่าง (ธนาคาร − ชีต): ${result.difference?.toFixed(2) ?? "อ่านไม่ได้"}` : `\n${e.note}`}`;
    // A reply failure must not repeat OCR or duplicate evidence.
    await telegramCall("sendMessage", { chat_id: chat, text, reply_parameters: { message_id: msg.message_id } }, "balance").catch(() => {});
    return Response.json({ ok: true });
  } catch { return new Response("Balance processing unavailable", { status: 503 }); }
  finally { running.delete(id); }
}
