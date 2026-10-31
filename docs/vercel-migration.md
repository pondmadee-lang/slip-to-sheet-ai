# Vercel website deployment

Website hosting stays on Vercel. Telegram and Gemini OCR run in Cloudflare Worker, with Google Sheets as the only datastore. Follow [the combined setup and cutover runbook](cloudflare-migration.md) for current configuration; the earlier whole-app hosting alternatives are superseded.

Use Node.js 22, `npm ci`, `npm run build`, and the checked-in `vercel.json`. Nitro generates `.vercel/output`; no static SPA rewrite is needed. Set server-only `APP_PASSWORD`, `SESSION_SECRET`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `WORKER_BACKEND_URL`, and `WORKER_RPC_SECRET`. Recovery calls remain behind requireUnlocked and use the RPC secret only server-side. Vercel rejects the Telegram webhook route; its live endpoint belongs to Worker.

The current stack is Vercel for the website, Cloudflare for Telegram/OCR processing, and Google Sheets for data. Keep migration experiments separate from production until credentials and live cutover checks pass. Deployment protection remains enabled; authenticated CLI checks do not establish public accessibility. Do not remove protection or widen sheet sharing as part of testing.
