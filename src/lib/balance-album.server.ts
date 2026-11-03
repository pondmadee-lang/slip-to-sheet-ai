import { captionBanks } from "./ledger";
import { handleBalanceWebhook, type BalanceMessage } from "./balance-webhook.server";
import { telegramCall } from "./telegram.server";
import { balanceTestMode } from "./balance-test.server";

type Context = { waitUntil(promise: Promise<unknown>): void };
type Batch = { messages: Map<number, BalanceMessage>; updated: number; started: number };
/** Transient coordination only; live evidence is persisted exclusively in Sheets. */
export class BalanceAlbum {
  private batches = new Map<string, Batch>();
  private completed = new Map<string, { expiry: number; caption: string | null; ids: Set<number> }>();
  constructor(private ctx: Context) {}
  fetch(request: Request) { return handleBalanceWebhook(request, (msg) => this.enqueue(msg)); }
  private enqueue(msg: BalanceMessage) {
    const now = Date.now(), key = `${msg.chat.id}:${msg.media_group_id}`;
    for (const [id, item] of this.completed) if (item.expiry <= now) this.completed.delete(id);
    const done = this.completed.get(key);
    if (done) {
      if (done.ids.has(msg.message_id)) return Response.json({ ok: true, testOnly: balanceTestMode() });
      if (!done.caption || done.ids.size >= 10 || (msg.caption?.trim() && msg.caption.trim() !== done.caption))
        return new Response("Album context conflict; resend as a new album", { status: 400 });
      done.ids.add(msg.message_id);
      this.ctx.waitUntil(this.process(msg, done.caption));
      return Response.json({ ok: true, testOnly: balanceTestMode() });
    }
    let batch = this.batches.get(key);
    if (!batch) {
      if (this.batches.size >= 20) return new Response("Busy", { status: 503 });
      batch = { messages: new Map(), updated: now, started: now };
      this.batches.set(key, batch);
      this.ctx.waitUntil(this.flush(key, batch));
    }
    if (!batch.messages.has(msg.message_id) && batch.messages.size >= 10) return new Response("Album too large", { status: 400 });
    batch.messages.set(msg.message_id, msg); batch.updated = now;
    return Response.json({ ok: true, testOnly: balanceTestMode() });
  }
  private async flush(key: string, batch: Batch) {
    try {
      do { await new Promise((resolve) => setTimeout(resolve, 2000)); }
      while (Date.now() - batch.updated < 2000 && Date.now() - batch.started < 10000);
      const messages = [...batch.messages.values()].sort((a, b) => a.message_id - b.message_id);
      const captions = [...new Set(messages.map((m) => m.caption?.trim()).filter((s): s is string => !!s))];
      const caption = captions.join(" "), banks = captionBanks(caption);
      this.completed.set(key, { expiry: Date.now() + 10 * 60_000, caption: banks.length === 1 && captions.length === 1 ? caption : null, ids: new Set(messages.map((m) => m.message_id)) });
      if (banks.length !== 1 || captions.length > 1 || caption.length > 4096) {
        await telegramCall("sendMessage", { chat_id: String(messages[0]!.chat.id), text: "🟡 ยังไม่บันทึกผล: อัลบั้มต้องระบุธนาคารเดียว เช่น SCB ในคำบรรยายเดียว กรุณาส่งอัลบั้มใหม่", reply_parameters: { message_id: messages[0]!.message_id } }, "balance");
        return;
      }
      // Three concurrent reads, at most ten photos. DO keeps this task alive beyond Worker waitUntil's limit.
      for (let i = 0; i < messages.length; i += 3) await Promise.all(messages.slice(i, i + 3).map((m) => this.process(m, caption)));
    } catch { /* No user data or upstream errors in logs. Test albums can be resent. */ }
    finally { this.batches.delete(key); }
  }
  private async process(m: BalanceMessage, caption: string) {
    const { media_group_id: _, ...single } = m;
    const response = await handleBalanceWebhook(new Request("https://internal/balance", { method: "POST", headers: { "X-Telegram-Bot-Api-Secret-Token": process.env["BALANCE_TELEGRAM_WEBHOOK_SECRET"] ?? "" }, body: JSON.stringify({ message: { ...single, caption } }) }));
    if (!response.ok) await telegramCall("sendMessage", { chat_id: String(m.chat.id), text: "🟡 ประมวลผลรูปนี้ยังไม่สำเร็จ กรุณาส่งรูปนี้ใหม่พร้อมชื่อธนาคาร", reply_parameters: { message_id: m.message_id } }, "balance").catch(() => {});
  }
}
