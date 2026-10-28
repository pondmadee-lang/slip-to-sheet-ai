# Slip To Sheet AI

เว็บตารางเทพสำหรับอ่านสลิปจาก Telegram บันทึก Google Sheets ตรวจรายการซ้ำและรายการรอตรวจ จัดการบัญชี วงเงินรายวัน Monitor Bank และรายงานรายเดือน

The website runs on Vercel; Cloudflare Worker receives Telegram images, calls Gemini directly and writes to the existing Google Sheets workbook. No Supabase is used. The previous deployment remains live until a verified cutover.

- Setup and cutover: [Vercel + Worker migration](docs/cloudflare-migration.md).
- Account limits: [Account limits](docs/account-limits.md).
- Server-only environment names: [.env.example](.env.example). Never commit credentials.
- Development: Node.js 22, `npm ci`, `npm run dev`.
- Validation: `npm test`, `npm run check:ocr`, `npx tsc --noEmit`.
- Worker: `npm run build:worker`, deploy with `wrangler.jsonc`.
- Website: `npm run build`, deploy `.vercel/output` to Vercel.

Google Sheets remains the only datastore. New slip images enter through Telegram; web server functions are password gated. Daily column J belongs to ARRAYFORMULA and is never written by the app.
