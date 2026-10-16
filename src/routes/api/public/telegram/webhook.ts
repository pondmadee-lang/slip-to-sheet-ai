import { createFileRoute } from "@tanstack/react-router";

async function secretFor(key: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`telegram-webhook:${key}`));
  return btoa(String.fromCharCode(...new Uint8Array(d))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function tg(method: string, body: object) {
  return (await import("@/lib/telegram.server")).telegramCall(method, body);
}

const reply = (chat_id: number, text: string, reply_to?: number) =>
  tg("sendMessage", { chat_id, text, parse_mode: "HTML", reply_parameters: reply_to ? { message_id: reply_to } : undefined });

const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c] ?? c);

async function handle(msg: any) {
  const chat = msg.chat.id as number;
  const author = "บอท";
  const L = await import("@/lib/ledger.server");

  const photoId = msg.photo?.length ? msg.photo[msg.photo.length - 1].file_id : msg.document?.mime_type?.startsWith("image/") ? msg.document.file_id : null;
  if (photoId) {
    try { await tg("sendChatAction", { chat_id: chat, action: "typing" }); } catch { /* cosmetic notification must not prevent receipt */ }
    const mid = String(msg.message_id);
    const metadata = { msgId: mid, chatId: String(chat), fileId: String(photoId) };
    // Persist only text identifiers before attempting download/OCR.
    const old = (await L.findMissing()).entries.find((e) => e.msgId === mid && e.chatId === String(chat));
    if (old && ["บันทึก", "รอตรวจ"].includes(old.result)) return reply(chat, "รายการนี้ถูกดำเนินการแล้ว — ไม่ลงซ้ำ", msg.message_id);
    await L.logSlip({ ...metadata, result: "รับรูป", ref: "", amount: "", row: "", note: msg.caption ?? "" });
    let r: Awaited<ReturnType<typeof L.scanImage>>;
    try { r = await L.scanImage(await (await import("@/lib/telegram.server")).downloadAsDataUrl(photoId)); }
    catch (e: any) {
      // Unreadable image: still put a "รอตรวจ" row in the sheet so nothing goes missing.
      const saved = await L.save({ kind: "transfer", from: `อ่านสลิปไม่ได้ (ข้อความ ${mid})`, to: "", amount: 0, author });
      await L.logSlip({ ...metadata, result: "รอตรวจ", ref: "", amount: "", row: String(saved.row), note: `อ่านไม่สำเร็จ: ${String(e?.message ?? e)}` });
      return reply(chat, `⚠️ อ่านสลิปไม่ได้ — ลงเป็น "รอตรวจ" แท็บ ${saved.tab} แถว ${saved.row}`, msg.message_id);
    }
    const s = r.slip;
    const log = (result: string, row = "", note = "") => L.logSlip({ ...metadata, result, ref: s.reference?.trim() ?? "", amount: String(s.amount ?? ""), row, note, raw: JSON.stringify(s) });
    if (!s.is_slip) { await log("ไม่ใช่สลิป"); return reply(chat, "❌ รูปนี้ไม่ใช่สลิปโอนเงิน", msg.message_id); }
    const info = `💸 <b>${(s.amount ?? 0).toLocaleString("th-TH", { minimumFractionDigits: 2 })} ฿</b> · ${s.time ?? "-"}\nจาก: ${esc(r.fromName ?? `${s.from_bank ?? ""} ${s.from_name ?? ""} ${s.from_account ?? ""}`)}${r.fromName ? " ✅" : " ⚠️"}\nถึง: ${esc(r.toName ?? `${s.to_bank ?? ""} ${s.to_name ?? ""} ${s.to_account ?? ""}`)}${r.toName ? " ✅" : " ⚠️"}\nอ้างอิง: <code>${esc(s.reference ?? "-")}</code>`;
    if (r.duplicate) { await log("ซ้ำ", "", r.duplicate); return reply(chat, `⛔ สลิปซ้ำ — ${esc(r.duplicate)}\n\n${info}`, msg.message_id); }
    let saved: Awaited<ReturnType<typeof L.save>>;
    try { saved = await L.save({
      kind: "transfer",
      // Unmatched account → raw text is not in the dropdown, so save() marks the row "รอตรวจ".
      from: r.fromName ?? (`${s.from_name ?? ""} ${s.from_bank ?? ""} ${s.from_account ?? ""}`.trim() || "ไม่ทราบบัญชีต้นทาง"),
      to: r.toName ?? `${s.to_name ?? ""} ${s.to_bank ?? ""} ${s.to_account ?? ""}`.trim(),
      amount: s.amount ?? 0,
      fee: s.fee || undefined,
      time: s.time && /^\d{2}:\d{2}$/.test(s.time) ? s.time : undefined,
      reference: s.reference?.trim() || undefined,
      slipBank: s.from_bank || undefined,
      author,
    }, await L.loadState(undefined, true)); } catch (e: any) { await log("บันทึกไม่สำเร็จ", "", String(e?.message ?? e)); throw e; }
    await log(saved.status === "รอตรวจ" ? "รอตรวจ" : "บันทึก", String(saved.row), `${r.fromName} → ${r.toName ?? ""}`);
    return reply(chat, saved.status === "รอตรวจ" ? `⚠️ บันทึกเป็น "รอตรวจ" แท็บ ${saved.tab} แถว ${saved.row} — จับคู่ไม่ได้: ${saved.missing.join(", ")}${s.amount ? "" : " / อ่านยอดไม่ได้"}\n\n${info}` : `✅ บันทึกแล้ว แท็บ ${saved.tab} แถว ${saved.row}\n\n${info}`, msg.message_id);
  }

  const text = (msg.text ?? "").trim();
  if (!text) return;
  if (text.startsWith("/start") || text.startsWith("/help"))
    return reply(chat, "ส่งรูปสลิปมาได้เลย ระบบจะอ่านและบันทึกลงตารางเทพให้อัตโนมัติ\n\nคำสั่งด่วน (ใช้ 4 ตัวท้ายเลขบัญชี):\n<code>W 3955 1000 20 12.00</code> กดเงิน (ค่าธรรมเนียม/เวลา ไม่ใส่ก็ได้)\n<code>-3955 0992 1000 12.00</code> ย้ายเงิน ไม่ลงสลิป\n<code>N ปอน 0992 ซื้อผัดไท 200</code> ค่าคงค้าง ลงช่อง N–S");
  const r = await L.executeCommand(text, author);
  if (r.status === "รอตรวจ")
    return reply(chat, `⚠️ บันทึกเป็น "รอตรวจ" แท็บ ${r.tab} แถว ${r.row} — 4 ตัวท้ายซ้ำหลายบัญชี กรุณาเลือกบัญชีในชีต\n${esc(r.summary)}`, msg.message_id);
  return reply(chat, `✅ ${esc(r.summary)}\nแท็บ ${r.tab} แถว ${r.row}`, msg.message_id);
}

export const Route = createFileRoute("/api/public/telegram/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const key = process.env['TELEGRAM_API_KEY'];
        if (!key) return new Response("not configured", { status: 500 });
        if ((request.headers.get("X-Telegram-Bot-Api-Secret-Token") ?? "") !== (await secretFor(key)))
          return new Response("Unauthorized", { status: 401 });
        const update: any = await request.json();
        const msg = update.message;
        if (!msg?.chat?.id) return Response.json({ ok: true });
        try {
          await handle(msg);
        } catch (e: any) {
          console.error(e);
          try { await reply(msg.chat.id, `❌ ${esc(String(e?.message ?? e)).slice(0, 400)}`, msg.message_id); } catch { /* Telegram transient failure */ }
          return Response.json({ ok: false }, { status: 503 });
        }
        return Response.json({ ok: true });
      },
    },
  },
});
