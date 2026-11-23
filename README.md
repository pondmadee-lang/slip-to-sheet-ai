# Combined deposit-withdrawal sync (website integration)

The home page **ซิงค์ฝาก-ถอน** control submits the selected daily tab, not today's date.
It accepts DD/MM/YY Buddhist years (2500–2599), validates real Gregorian dates,
and rejects dates before 2000 or after today in Bangkok. Legacy DDMMYY tabs are
rejected because the runner writes slash-form tabs only. Confirmation warns that
matched accounts' AE withdrawals and AD deposits are sync targets and other accounts
retain their amounts. **Deposits do not currently sync:** until the backoffice URL,
authentication and bill schema are configured, the runner neither fetches deposits
nor writes AD. The confirmation states this before starting.

Configure these **server-only** environment variables on the website host (never
prefix with `VITE_`):

- `WITHDRAWAL_RUNNER_URL`: HTTPS origin, e.g. `https://runner.example.com`, optionally
  ending in `/`. No credentials, other path, query or fragment.
- `WITHDRAWAL_RUNNER_SECRET`: random secret of at least 32 characters, shared with
  the bridge, separate from website/session/Worker secrets.

The separately managed Node runner must stay on. Configure its HTTPS tunnel
separately; this repository change does not install, start or deploy the bridge,
tunnel or website. Both endpoints require `Authorization: Bearer <secret>`:

- The website always starts `POST /jobs` with `{ "day": "YYYY-MM-DD", "kind": "both" }`.
  Started and running responses are `{ id, day, kind: "both", status: "running" }`.
- `GET /jobs/{uuid}` returns `running`, `partial`, `success` or `error`. A partial
  result is `{ id, day, kind: "both", status: "partial", result: { kind: "both",
  tabName, withdrawal, deposit: { status: "pending", message } } }`; `withdrawal`
  contains `matchedAccounts`, `changedAccounts`, `totalAmount`,
  `otherSheetAccountsNotInCcpay` and `tabName`. The only accepted pending message is
  `ยังไม่ได้รับข้อมูลเว็บหลังบ้านสำหรับรายการเติมเงิน จึงยังไม่ดึงและไม่เขียนยอดฝากในคอลัมน์ AD`.
  A future fully successful combined job keeps that result shape with
  `deposit.status: "success"`; this is not currently available.
- For backward compatibility, the runner accepts legacy `{ "day" }` requests as
  `kind: "withdraw"`. Their running response includes that kind and their old success
  result remains the flat withdrawal object. The new website never starts these jobs.

Both website functions require an unlocked session, validate input, reject redirects,
and use a 15-second upstream timeout. Responses use strict discriminated Zod parsing;
only validated fields are returned. Both combined and nested withdrawal tab names
must match the requested day. Upstream error text is deliberately replaced with a
generic message to avoid leaking credentials. Polling runs every 3 seconds for at
most 10 minutes, with no automatic retries. Partial completion refreshes dashboard
and daily summary queries and unlocks the start button because withdrawal completion
is known, but the UI warns not to click again blindly: inspect AE, AD and the runner
first. Stopping observation/unmounting does **not** cancel the runner. On failure,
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
