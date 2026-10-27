# Slip To Sheet AI

เว็บตารางเทพสำหรับอ่านสลิปจาก Telegram บันทึก Google Sheets ตรวจรายการซ้ำและรายการรอตรวจ จัดการบัญชี วงเงินรายวัน Monitor Bank และรายงานรายเดือน

## Vercel migration branch

This branch removes the runtime and build dependency on Lovable. It uses TanStack Start + Nitro on Vercel, direct Gemini OCR, Google Service Account OAuth for the existing Sheets workbook, and Telegram Bot API. The previous Lovable deployment stays live until a verified cutover.

- Setup, credentials, verification, bot cutover and rollback: [Vercel migration](docs/vercel-migration.md).
- Account-limit behavior: [Account limits](docs/account-limits.md).
- Server-only variable names: [.env.example](.env.example). Never commit real credentials.
- Development: Node.js >=22.12, npm ci, npm run dev.
- Validation: npm test, npm run check:ocr, npx tsc --noEmit, npm run build.
- Build output: .vercel/output (server functions plus static assets).

Google Sheets remains the only datastore. New slip images enter through Telegram; web server functions are password gated. Daily column J belongs to the existing ARRAYFORMULA and is never written by the app.
