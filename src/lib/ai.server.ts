import { z } from "zod";

export type SlipData = {
  is_slip: boolean;
  from_bank: string | null;
  from_name: string | null;
  from_account: string | null;
  to_bank: string | null;
  to_name: string | null;
  to_account: string | null;
  amount: number | null;
  fee: number | null;
  date: string | null;
  time: string | null;
  reference: string | null;
};

const PROMPT = `You read Thai bank transfer slips (KBANK, SCB, KTB, BBL, GSB, TTB, Krungsri/BAY, PromptPay, etc).
Return ONLY a json object with keys:
is_slip (boolean), from_bank, from_name, from_account, to_bank, to_name, to_account, amount (number), fee (number or null),
date (as printed), time (HH:MM 24h), reference (transaction reference / เลขที่รายการ).
Banks as codes: KBANK, SCB, KTB, BBL, GSB, TTB, BAY, PROMPTPAY, or the printed name if other.
Identify each bank from the TEXT printed next to that party (bank name / logo caption), never from the slip's color theme or app layout:
- BBL = ธนาคารกรุงเทพ / Bangkok Bank / Bualuang (บัวหลวง), dark-blue lotus logo. "กรุงเทพ" alone means BBL, NOT KBANK.
- KBANK = ธนาคารกสิกรไทย / Kasikornbank / K PLUS, green rice-grain logo. Only use KBANK if กสิกร/Kasikorn/K PLUS is actually printed.
- KTB = กรุงไทย / Krungthai (light blue). BAY = กรุงศรี / Krungsri (yellow). SCB = ไทยพาณิชย์ (purple).
A K PLUS slip (issued by KBANK) can still send to or receive from BBL — judge from_bank and to_bank separately.
If unsure between BBL and KBANK, choose the one whose name text is printed; if none is printed, use null.
Copy account numbers exactly as printed including masking like xxx-x-x3364-x. Names exactly as printed (Thai OK).
Use null for anything not visible. No markdown.`;

export async function readSlip(dataUrl: string): Promise<SlipData> {
  const key = process.env["GEMINI_API_KEY"];
  if (!key) throw new Error("ยังไม่ได้ตั้ง GEMINI_API_KEY ฝั่งเซิร์ฟเวอร์");
  const image = dataUrl.match(/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!image || image[2]!.length > 20_000_000)
    throw new Error("รูปภาพสลิปไม่ถูกต้องหรือมีขนาดใหญ่เกินไป");
  const model = process.env["GEMINI_MODEL"] || "gemini-3.1-flash-lite";
  const fallback = process.env["GEMINI_CONFIRM_MODEL"] || "gemini-3.1-pro-preview";
  try {
    const first = await readGemini(image[1]!, image[2]!, key, model, false);
    if (first.is_slip && first.amount && first.amount > 0 &&
      [first.from_bank, first.to_bank, first.from_account, first.to_account, first.reference].every((v) => !!v?.trim())) return first;
  } catch {
    // API/network failures and malformed or incomplete OCR also get one Pro pass.
    // Never log upstream responses or reuse a failed result as a valid slip.
  }
  return readGemini(image[1]!, image[2]!, key, fallback, true);
}

const slipSchema = z.object({
  is_slip: z.boolean(),
  from_bank: z.string().nullable(),
  from_name: z.string().nullable(),
  from_account: z.string().nullable(),
  to_bank: z.string().nullable(),
  to_name: z.string().nullable(),
  to_account: z.string().nullable(),
  amount: z.number().finite().min(0).nullable(),
  fee: z.number().finite().min(0).nullable(),
  date: z.string().nullable(),
  time: z.string().nullable(),
  reference: z.string().nullable(),
});
const responseSchema = {
  type: "OBJECT",
  properties: Object.fromEntries(
    Object.keys(slipSchema.shape).map((name) => [
      name,
      name === "is_slip"
        ? { type: "BOOLEAN" }
        : { type: ["amount", "fee"].includes(name) ? "NUMBER" : "STRING", nullable: true },
    ]),
  ),
  required: Object.keys(slipSchema.shape),
};

async function readGemini(
  mimeType: string,
  data: string,
  key: string,
  model: string,
  confirm: boolean,
): Promise<SlipData> {
  if (!/^[a-zA-Z0-9._-]+$/.test(model)) throw new Error("GEMINI_MODEL ไม่ถูกต้อง");
  let response: Response;
  for (let attempt = 0; ; attempt++) {
    try {
      response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: "POST",
          headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
          signal: AbortSignal.timeout(45_000),
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: PROMPT }] },
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: confirm
                      ? "Recheck this image carefully. A real Thai bank slip may have a cropped or faint logo. Extract only visible values; do not invent missing digits."
                      : "Extract this slip as JSON.",
                  },
                  { inlineData: { mimeType, data } },
                ],
              },
            ],
            generationConfig: {
              responseMimeType: "application/json",
              responseSchema,
              maxOutputTokens: 4096,
            },
          }),
        },
      );
    } catch {
      throw new Error("เชื่อมต่อ Gemini ไม่สำเร็จหรือหมดเวลา กรุณาลองใหม่");
    }
    if ((response.status === 429 || response.status >= 500) && attempt < 1) {
      await response.text();
      await new Promise((r) => setTimeout(r, 1500));
      continue;
    }
    break;
  }
  if (!response.ok) {
    if (response.status === 401 || response.status === 403)
      throw new Error("Gemini API key ไม่มีสิทธิ์ใช้งาน กรุณาตรวจการตั้งค่า");
    if (response.status === 429)
      throw new Error("Gemini เกินโควตาหรือเรียกถี่เกินไป กรุณารอสักครู่");
    throw new Error(`อ่านสลิปด้วย Gemini ไม่สำเร็จ [${response.status}]`);
  }
  const result = (await response.json()) as {
    candidates?: {
      finishReason?: string;
      content?: { parts?: { text?: string; thought?: boolean }[] };
    }[];
  };
  const candidate = result.candidates?.[0];
  if (candidate?.finishReason !== "STOP")
    throw new Error("Gemini ตอบไม่ครบหรือไม่สามารถอ่านรูปนี้ได้");
  const text =
    candidate.content?.parts
      ?.filter((p) => !p.thought)
      .map((p) => p.text ?? "")
      .join("") ?? "";
  try {
    return slipSchema.parse(JSON.parse(text));
  } catch {
    throw new Error("Gemini ส่งข้อมูลสลิปไม่ครบหรือรูปแบบไม่ถูกต้อง กรุณาตรวจรายการ");
  }
}
