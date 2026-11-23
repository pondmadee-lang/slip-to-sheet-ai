# Withdrawal sync (website integration)

The home page **ซิงค์รายการถอน** control submits the selected daily tab, not today's date.
It accepts DD/MM/YY Buddhist years (2500–2599), validates real Gregorian dates,
and rejects dates before 2000 or after today in Bangkok. Legacy DDMMYY tabs are
rejected because the runner writes slash-form tabs only. Confirmation warns
that matching accounts' AE withdrawal amounts will be overwritten; other accounts
retain their amounts. Success reports matched/changed counts, total amount and
retained account count, then refreshes dashboard and daily summary queries.

Configure these **server-only** environment variables on the website host (never
prefix with `VITE_`):

- `WITHDRAWAL_RUNNER_URL`: HTTPS origin, e.g. `https://runner.example.com`, optionally
  ending in `/`. No credentials, other path, query or fragment.
- `WITHDRAWAL_RUNNER_SECRET`: random secret of at least 32 characters, shared with
  the bridge, separate from website/session/Worker secrets.

The separately managed Node runner must stay on. Configure its HTTPS tunnel
separately; this repository change does not install, start or deploy the bridge,
tunnel or website. Both endpoints require `Authorization: Bearer <secret>`:

- `POST /jobs` with `{ "day": "YYYY-MM-DD" }` returns `{ id, day, status: "running" }`.
- `GET /jobs/{uuid}` returns `{ id, day, status: "running" | "success" | "error" }`.
  Success includes `result: { matchedAccounts, changedAccounts, totalAmount,
  otherSheetAccountsNotInCcpay, tabName }`. Counts are nonnegative integers,
  `otherSheetAccountsNotInCcpay` is the retained-account **count**, totalAmount is a
  nonnegative finite number, and tabName must represent the requested day.

Both website functions require an unlocked session, validate input, reject
redirects, and use a 15-second upstream timeout. Only validated response fields
are returned; upstream error text is deliberately replaced with a generic message
to avoid leaking credentials. Polling runs every 3 seconds for at most 10 minutes,
with no automatic retries. Stopping observation/unmounting does **not** cancel the
runner. On failure, cancellation or timeout, the start control remains locked for
that mounted page: inspect the job on the runner and AE in the sheet before
reloading and explicitly starting again. The ref guard prevents duplicate clicks
in this page only; the bridge must enforce concurrency safety across tabs/users.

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
