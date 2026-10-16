import { createFileRoute } from "@tanstack/react-router";

const GW = "https://connector-gateway.lovable.dev/telegram";

async function secretFor(key: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`telegram-webhook:${key}`));
  return btoa(String.fromCharCode(...new Uint8Array(d))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function hdr() {
  return {
    Authorization: `Bearer ${process.env['LOVABLE_API_KEY']}`,
    "X-Connection-Api-Key": process.env['TELEGRAM_API_KEY']!,
  };
}

async function tg(method: string, body: object) {
  const r = await fetch(`${GW}/${method}`, {
    method: "POST",
    headers: { ...hdr(), "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) console.error(`Telegram ${method} ${r.status}: ${await r.text()}`);
  return r.ok ? r.json() : null;
}

const reply = (chat_id: number, text: string, reply_to?: number) =>
  tg("sendMessage", { chat_id, text, parse_mode: "HTML", reply_parameters: reply_to ? { message_id: reply_to } : undefined });

const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;" })[c]!);

async function downloadAsDataUrl(fileId: string) {
  const f: any = await tg("getFile", { file_id: fileId });
  const path = f?.result?.file_path;
  if (!path) throw new Error("ดาวน์โหลดรูปไม่สำเร็จ");
  const r = await fetch(`${GW}/file/${path}`, { headers: hdr() });
  if (!r.ok) throw new Error("ดาวน์โหลดรูปไม่สำเร็จ");
  const buf = new Uint8Array(await r.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  const mime = path.endsWith(".png") ? "image/png" : path.endsWith(".webp") ? "image/webp" : "image/jpeg";
  return `data:${mime};base64,${btoa(bin)}`;
}

async function handle(msg: any) {
  const chat = msg.chat.id as number;
  const author = "บอท";
  const L = await import("@/lib/ledger.server");

  const photoId = msg.photo?.length ? msg.photo[msg.photo.length - 1].file_id : msg.document?.mime_type?.startsWith("image/") ? msg.document.file_id : null;
  if (photoId) {
    await tg("sendChatAction", { chat_id: chat, action: "typing" });
    const mid = String(msg.message_id);
    let r: Awaited<ReturnType<typeof L.scanImage>>;
    try { r = await L.scanImage(await downloadAsDataUrl(photoId)); }
    catch (e: any) { await L.logSlip({ msgId: mid, result: "อ่านไม่สำเร็จ", ref: "", amount: "", row: "", note: String(e?.message ?? e) }); throw e; }
    const s = r.slip;
    const log = (result: string, row = "", note = "") => L.logSlip({ msgId: mid, result, ref: s.reference?.trim() ?? "", amount: String(s.amount ?? ""), row, note, raw: JSON.stringify(s) });
    if (!s.is_slip) { await log("ไม่ใช่สลิป"); return reply(chat, "❌ รูปนี้ไม่ใช่สลิปโอนเงิน", msg.message_id); }
    const info = `💸 <b>${(s.amount ?? 0).toLocaleString("th-TH", { minimumFractionDigits: 2 })} ฿</b> · ${s.time ?? "-"}\nจาก: ${esc(r.fromName ?? `${s.from_bank ?? ""} ${s.from_name ?? ""} ${s.from_account ?? ""}`)}${r.fromName ? " ✅" : " ⚠️"}\nถึง: ${esc(r.toName ?? `${s.to_bank ?? ""} ${s.to_name ?? ""} ${s.to_account ?? ""}`)}${r.toName ? " ✅" : " ⚠️"}\nอ้างอิง: <code>${esc(s.reference ?? "-")}</code>`;
    if (r.duplicate) { await log("ซ้ำ", "", r.duplicate); return reply(chat, `⛔ สลิปซ้ำ — ${esc(r.duplicate)}\n\n${info}`, msg.message_id); }
    if (!r.fromName || !s.amount) { await log("จับคู่ไม่ได้", "", `${s.from_bank ?? ""} ${s.from_name ?? ""} ${s.from_account ?? ""} → ${s.to_name ?? ""} ${s.time ?? ""}`); return reply(chat, `⚠️ จับคู่บัญชีต้นทางไม่ได้ ยังไม่บันทึก\nกรุณาบันทึกผ่านหน้าเว็บ\n\n${info}`, msg.message_id); }
    let saved: Awaited<ReturnType<typeof L.save>>;
    try { saved = await L.save({
      kind: "transfer",
      from: r.fromName,
      to: r.toName ?? `${s.to_name ?? ""} ${s.to_bank ?? ""} ${s.to_account ?? ""}`.trim(),
      amount: s.amount,
      fee: s.fee || undefined,
      time: s.time && /^\d{2}:\d{2}$/.test(s.time) ? s.time : undefined,
      reference: s.reference?.trim() || undefined,
      slipBank: s.from_bank || undefined,
      author,
    }, r.state); } catch (e: any) { await log("บันทึกไม่สำเร็จ", "", String(e?.message ?? e)); throw e; }
    await log(saved.status === "รอตรวจ" ? "รอตรวจ" : "บันทึก", String(saved.row), `${r.fromName} → ${r.toName ?? ""}`);
    return reply(chat, saved.status === "รอตรวจ" ? `⚠️ บันทึกเป็น "รอตรวจ" แท็บ ${saved.tab} แถว ${saved.row} — ไม่พบใน dropdown: ${saved.missing.join(", ")}\n\n${info}` : `✅ บันทึกแล้ว แท็บ ${saved.tab} แถว ${saved.row}\n\n${info}`, msg.message_id);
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
          await reply(msg.chat.id, `❌ ${esc(String(e?.message ?? e)).slice(0, 400)}`, msg.message_id);
        }
        return Response.json({ ok: true });
      },
    },
  },
});
