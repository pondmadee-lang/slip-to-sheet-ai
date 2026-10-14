import { createOpenAI } from "@ai-sdk/openai";
import { streamText } from "ai";

const RUN = "X-Lovable-AIG-Run-ID";
function runIdFetch() {
  let runId: string | undefined;
  return async (input: RequestInfo | URL, init?: RequestInit) => {
    const h = new Headers(init?.headers);
    if (runId && !h.has(RUN)) h.set(RUN, runId);
    const res = await fetch(input, { ...init, headers: h });
    runId ??= res.headers.get(RUN)?.trim() || undefined;
    return res;
  };
}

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
Copy account numbers exactly as printed including masking like xxx-x-x3364-x. Names exactly as printed (Thai OK).
Use null for anything not visible. No markdown.`;

export async function readSlip(dataUrl: string): Promise<SlipData> {
  const key = process.env['LOVABLE_API_KEY'];
  if (!key) throw new Error("AI ยังไม่พร้อมใช้งาน");
  const provider = createOpenAI({
    baseURL: "https://ai.gateway.lovable.dev/v1",
    apiKey: key,
    headers: { "Lovable-API-Key": key, "X-Lovable-AIG-SDK": "vercel-ai-sdk" },
    fetch: runIdFetch(),
  });
  let failure: unknown;
  const result = streamText({
    model: provider.responses("openai/gpt-6-astra"),
    instructions: PROMPT,
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: "Extract this slip as json." },
          { type: "image", image: new URL(dataUrl) },
        ],
      },
    ],
    onError: ({ error }: { error: unknown }) => {
      failure = error;
    },
    providerOptions: {
      openai: {
        forceReasoning: true,
        reasoningEffort: "low",
        reasoningSummary: "auto",
        store: false,
        include: ["reasoning.encrypted_content"],
      },
    },
  } as any);
  const text = await result.text;
  if (failure && !text) {
    const e: any = failure;
    const status = e?.statusCode ?? e?.status;
    if (status === 402) throw new Error("เครดิต AI หมด กรุณาเติมเครดิตใน Settings → Plans & credits");
    if (status === 429) throw new Error("ระบบ AI ไม่ว่าง กรุณาลองใหม่สักครู่");
    throw new Error(`อ่านสลิปไม่สำเร็จ: ${e?.message ?? e}`);
  }
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("AI ไม่สามารถอ่านสลิปนี้ได้");
  return JSON.parse(m[0]) as SlipData;
}
