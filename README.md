# Combined deposit-withdrawal sync (website integration)

Use the existing **ดึงยอดรายการฝาก - ถอน** control for the usual workflow. The
automatic runner button **ซิงค์ฝาก-ถอน** is no longer shown on the home page.
To import just CCPay withdrawals from a file, select the daily tab, click **นำเข้ายอดถอน CCPay**,
choose the UTF-8 daily-close CSV (up to 128 KiB), and confirm the date. This
separate action validates all 28 withdrawal accounts and writes their `บอทโอน`
amounts only in AE. It does not contact CCPay or WingClub and does not write AD or
change accounts outside the file.
It accepts DD/MM/YY Buddhist years (2500–2599), validates real Gregorian dates,
and rejects dates before 2000 or after today in Bangkok. Legacy DDMMYY tabs are
rejected because the runner writes slash-form tabs only. Confirmation warns that AE
withdrawals are written while WingClub deposits are read and compared with AD.
**AD is still read-only:** a verified deposit result reports counts/totals/differences,
but the runner does not write AD until the dry-run findings have been reviewed.
WingClub's `/amb/summary/withdraw` page is deliberately not used; CCPay
`daily-close → botOut.amount` remains the withdrawal source of truth.

Configure these **server-only** environment variables on the website host (never
prefix with `VITE_`):

- `WITHDRAWAL_RUNNER_URL`: HTTPS origin, e.g. `https://runner.example.com`, optionally
  ending in `/`. No credentials, other path, query or fragment.
- `WITHDRAWAL_RUNNER_SECRET`: random secret of at least 32 characters, shared with
  the bridge, separate from website/session/Worker secrets.

The separately managed Node runner must stay on. Configure its HTTPS tunnel
separately; this repository change does not install, start or deploy the bridge,
tunnel or website. Both endpoints require `Authorization: Bearer <secret>`:

- The legacy combined runner API still accepts `POST /jobs` with `{ "day": "YYYY-MM-DD", "kind": "both" }`.
  The CSV-only button uses `{ "day": "YYYY-MM-DD", "kind": "withdraw", "csv": "<UTF-8 report text>" }`.
  Combined jobs cannot accept a CSV. Update the standalone runner before deploying
  the CSV button. A malformed CSV returns `422` before starting a job.
  Started and running responses are `{ id, day, kind, status: "running" }`.
- `GET /jobs/{uuid}` returns `running`, `partial`, `success` or `error`. A partial
  result includes the bounded withdrawal summary plus either `deposit.status:
  "pending"` when WingClub could not be read, or `deposit.status: "verified"` with
  safe aggregate counts and amounts when WingClub was filtered and compared with AD.
  The upload is sent over the gated server-side runner connection. Job responses
  never include raw rows, names, account numbers, sessions or upstream errors.
  A future fully successful combined job keeps that result shape with
  `deposit.status: "success"`; this is reserved for verified AD writes.
- For backward compatibility, the runner accepts legacy `{ "day" }` requests as
  `kind: "withdraw"`. Their running response includes that kind and their old success
  result remains the flat withdrawal object, also used by the CSV import on success.

All three website functions require an unlocked session, validate input, reject redirects,
and use a 15-second upstream timeout. Responses use strict discriminated Zod parsing;
only validated fields are returned. Both combined and nested withdrawal tab names
must match the requested day. Upstream error text is deliberately replaced with a
generic message to avoid leaking credentials. Polling runs every 3 seconds for at
most 10 minutes, with no automatic retries. Partial completion refreshes dashboard
and daily summary queries and unlocks the start button because withdrawal completion
is known. A verified deposit displays aggregate comparison results but still warns
that AD was not written; inspect AE, AD and the runner before starting again.
Stopping observation/unmounting does **not** cancel the runner. On failure,
cancellation or timeout, the start control remains locked for that mounted page:
inspect the job on the runner and AE/AD in the sheet before reloading and explicitly
starting again. The ref guard prevents duplicate clicks in this page only; the bridge
must enforce concurrency safety across tabs/users.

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
