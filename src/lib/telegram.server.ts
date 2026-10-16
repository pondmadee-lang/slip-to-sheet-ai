const GW = "https://connector-gateway.lovable.dev/telegram";
function headers() {
  const key = process.env['LOVABLE_API_KEY'];
  const connection = process.env['TELEGRAM_API_KEY'];
  if (!key || !connection) throw new Error("ยังไม่ได้เชื่อมต่อ Telegram");
  return { Authorization: `Bearer ${key}`, "X-Connection-Api-Key": connection };
}
export async function telegramCall(method: string, body: object) {
  const res = await fetch(`${GW}/${method}`, { method: "POST", headers: { ...headers(), "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!res.ok) { const error = await res.text(); console.error(`Telegram ${res.status}: ${error}`); throw new Error(`Telegram [${res.status}]: ${error}`); }
  const data = await res.json() as { ok: boolean; result?: any; description?: string };
  if (!data.ok) throw new Error(`Telegram: ${data.description ?? "request failed"}`);
  return data;
}
/** Download only into memory for OCR; never persist image bytes. */
export async function downloadAsDataUrl(fileId: string) {
  const f = await telegramCall("getFile", { file_id: fileId });
  const path = f.result?.file_path;
  if (!path) throw new Error("ดาวน์โหลดรูปไม่สำเร็จ");
  const res = await fetch(`${GW}/file/${path}`, { headers: headers() });
  if (!res.ok) { const error = await res.text(); console.error(`Telegram file ${res.status}: ${error}`); throw new Error(`ดาวน์โหลดรูปไม่สำเร็จ [${res.status}]: ${error}`); }
  const bytes = new Uint8Array(await res.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  const mime = path.endsWith(".png") ? "image/png" : path.endsWith(".webp") ? "image/webp" : "image/jpeg";
  return `data:${mime};base64,${btoa(binary)}`;
}