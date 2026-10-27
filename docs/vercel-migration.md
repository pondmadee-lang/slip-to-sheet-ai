# Vercel + Gemini migration

The migration branch runs without Lovable hosting, build tooling, AI gateway, Sheets connector, or Telegram connector. Google Sheets remains the only datastore; the existing workbook and daily formulas are retained. Do not merge this branch into the Lovable production branch before the Vercel project has its secrets and passes the checks below.

## Provision

1. Connect Vercel to this repository and deploy the migration branch as a preview. Use the `TanStack Start` preset, Node.js 22 or newer, and the checked-in `vercel.json`. Nitro generates `.vercel/output`; do not set a static `dist` output or SPA catch-all rewrite. Set Vercel's production branch to this migration branch until the final reviewed main-branch cutover, so the existing Lovable main remains intact.
2. Create a Google service account, enable Google Sheets API, and grant that service account Editor access to the existing workbook. Set its JSON credential as `GOOGLE_SERVICE_ACCOUNT_JSON` in Vercel, never Git or chat. `sheets.server.ts` is still the sole Sheets access layer; Google OAuth tokens refresh server-side.
3. Set `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `APP_PASSWORD`, and a random `SESSION_SECRET` of at least 32 characters. Use the Vercel secret settings for Production and the preview used for verification. `.env.example` lists names only. No `VITE_` secrets.
4. Gemini calls Google's API directly. `GEMINI_MODEL` defaults to `gemini-3.8-flash`; select a model available to your API project. Negative or amountless results receive a second check, optionally with `GEMINI_CONFIRM_MODEL`. Unreadable, blocked, or malformed output stays an error for existing pending-review handling. No real OCR trial has been run without credentials.

## Verify before switching the bot

- Confirm preview deployment succeeds, `/unlock` loads, and protected pages reject unauthenticated users.
- Unlock and compare a read-only account/day view and Monitor Bank against the current workbook. Verify the single-account limit field is prefilled. Do not import duplicate historical transactions.
- Confirm the service account can read the intended workbook and perform an explicitly identified reversible test write, then read back and restore it.
- Verify direct Telegram `getMe` and `getWebhookInfo` without logging the token, and direct Gemini OCR with a user-selected test slip. Account masks, reference, bank identity, amount, and date must match.
- Preview deployments may have Vercel authentication protection. Telegram needs a publicly reachable webhook; do not disable the app's own password gate. Make production reachable at its final domain before cutover.

## Cutover and rollback

Keep Lovable live until all checks pass. Switch the existing bot once using `setWebhook`: `url=https://<production-domain>/api/public/telegram/webhook`, `secret_token` equal to `TELEGRAM_WEBHOOK_SECRET`, `max_connections=1`, `allowed_updates=["message"]`, and **do not drop pending updates**. Send one new test slip and verify one ledger row, Slip Log status, and the bot reply. Check `getWebhookInfo` for delivery errors. Retain the previous webhook URL/secret securely for rollback; never print secrets in output.

The handler awaits processing before acknowledging delivery. Nitro config allocates up to 300 seconds; the selected Vercel plan must support this duration. Existing serialization, processing guards, read caches and reference checks are per-instance, not a distributed transaction/lock. `max_connections=1` reduces concurrent Telegram delivery but does not serialize manual web writes across Vercel instances. This limitation must be accounted for in concurrent-load verification before production cutover; do not claim cross-instance exactly-once behavior.

This branch does not create a Vercel project, grant sheet permissions, set production secrets, switch Telegram, delete accounts, or shut down Lovable by itself. Those live operations must be completed and verified separately.
