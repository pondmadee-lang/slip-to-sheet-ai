type Bot = "slip" | "balance";
function token(bot: Bot = "slip") {
  const key = process.env[bot === "balance" ? "BALANCE_TELEGRAM_BOT_TOKEN" : "TELEGRAM_BOT_TOKEN"];
  if (!key) throw new Error(`ยังไม่ได้ตั้ง ${bot === "balance" ? "BALANCE_TELEGRAM_BOT_TOKEN" : "TELEGRAM_BOT_TOKEN"}`);
  return key;
}
/** Retry transient failures (network errors, 429, 5xx) with exponential backoff. */
async function fetchRetry(url: string, init: RequestInit, tries = 4): Promise<Response> {
  for (let i = 0; ; i++) {
    try {
      const res = await fetch(url, init);
      if ((res.status === 429 || res.status >= 500) && i < tries - 1) { await res.text().catch(() => {}); }
      else return res;
    } catch { if (i >= tries - 1) throw new Error("เชื่อมต่อ Telegram ไม่สำเร็จ"); }
    await new Promise((r) => setTimeout(r, 800 * 2 ** i));
  }
}
export async function telegramCall(method: string, body: object, bot: Bot = "slip") {
  const res = await fetchRetry(`https://api.telegram.org/bot${token(bot)}/${method}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`Telegram [${res.status}]`);
  const data = await res.json() as { ok: boolean; result?: any; description?: string };
  if (!data.ok) throw new Error(`Telegram: ${data.description ?? "request failed"}`);
  return data;
}
/** Download only into memory for OCR; never persist image bytes. */
export async function downloadAsDataUrl(fileId: string, bot: Bot = "slip") {
  const f = await telegramCall("getFile", { file_id: fileId }, bot);
  const path = f.result?.file_path;
  if (!path) throw new Error("ดาวน์โหลดรูปไม่สำเร็จ");
  if (!/^[\w/.-]+$/.test(path) || path.includes("..")) throw new Error("รูปแบบไฟล์ Telegram ไม่ถูกต้อง");
  const res = await fetchRetry(`https://api.telegram.org/file/bot${token(bot)}/${path}`, {});
  if (!res.ok) throw new Error(`ดาวน์โหลดรูปไม่สำเร็จ [${res.status}]`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const mime = path.endsWith(".png") ? "image/png" : path.endsWith(".webp") ? "image/webp" : "image/jpeg";
  return `data:${mime};base64,${btoa(binary)}`;
}
