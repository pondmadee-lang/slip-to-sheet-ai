import { JWT } from "google-auth-library";

let client: JWT | undefined;
export async function googleSheetsHeaders(): Promise<Record<string, string>> {
  if (!client) {
    let credentials: { client_email?: string; private_key?: string };
    try {
      credentials = JSON.parse(process.env["GOOGLE_SERVICE_ACCOUNT_JSON"] ?? "");
    } catch {
      throw new Error("กรุณาตั้ง GOOGLE_SERVICE_ACCOUNT_JSON ฝั่งเซิร์ฟเวอร์");
    }
    if (!credentials.client_email || !credentials.private_key)
      throw new Error("ข้อมูล Google Service Account ไม่ครบ");
    client = new JWT({
      email: credentials.client_email,
      key: credentials.private_key,
      scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });
  }
  let headers: Headers;
  try {
    headers = await client.getRequestHeaders();
  } catch {
    throw new Error("ยืนยันสิทธิ์ Google ไม่สำเร็จ กรุณาตรวจ Service Account");
  }
  const authorization = headers.get("authorization");
  if (!authorization) throw new Error("Google ไม่ส่ง access token กรุณาตรวจ Service Account");
  return { Authorization: authorization, "Content-Type": "application/json" };
}
