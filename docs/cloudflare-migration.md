# Vercel website + Cloudflare Telegram/OCR

The website stays on Vercel. Cloudflare Worker serves only `/health`, `/api/public/telegram/webhook` and authenticated `/api/internal/slips`. Google Sheets is the only datastore; no Supabase is used.

Build and deploy in this order:

1. `npm ci`, `npm test`, `npx tsc --noEmit`, `npm run check:worker`.
2. `npm run build:worker` validates the native Wrangler bundle in `.output/worker`, then `npx wrangler deploy --config wrangler.jsonc` deploys the same source entry `src/server.worker.ts`.
3. `npm run build` creates the separate Vercel artifact; deploy with `vercel deploy --prebuilt --prod`.

Worker secrets: `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `WORKER_RPC_SECRET`. Use a distinct generated RPC secret and configure the same value in Vercel. Never put secrets in VITE_ variables, source, chat or logs. Worker does not serve web pages or static assets.

Do not deploy the Nitro/Vite SSR bundle to Worker. Its second-stage CommonJS runtime can leave `createRequire('node:process')` unresolved at receipt processing time, even when health checks pass. Wrangler must bundle the TypeScript Worker source directly so it resolves Google Auth dependencies and Node compatibility shims in one pass. Vite/Nitro is only used for the Vercel website.

OCR first uses `gemini-3.1-flash-lite` (`GEMINI_MODEL`). If its request fails, its output is invalid/incomplete, or it cannot identify a slip with a positive amount, both banks, both accounts and a reference, the same image gets one fallback pass using `gemini-3.1-pro-preview` (`GEMINI_CONFIRM_MODEL`). A complete primary result does not call Pro. Failure of both models keeps the existing pending-review behavior. This fallback does not detect every confidently incorrect field; visual validation remains required.

Vercel secrets: `APP_PASSWORD`, `SESSION_SECRET`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `WORKER_RPC_SECRET`; set `WORKER_BACKEND_URL=https://slip-to-sheet-ai.pondmadee.workers.dev`. Password-gated recovery buttons call the Worker server-to-server. Gemini and Telegram bot credentials stay on the Worker. Vercel owns ordinary workbook reads and maintenance through the existing Sheets access layer.

Share the existing workbook with the service-account email as Editor and store its JSON in both server environments. Public link sharing alone does not authorize writes. Service-account configuration and isolated reversible workbook write verification are complete; final bot cutover checks remain pending.

Before cutover, verify Vercel login, account/Monitor Bank reads, Worker health, denied unauthenticated RPC, a reversible workbook write and real OCR. Keep the old bot webhook until these pass. Then set Telegram webhook to `https://slip-to-sheet-ai.pondmadee.workers.dev/api/public/telegram/webhook` with the Worker secret, `max_connections=1`, `allowed_updates=["message"]`, without dropping pending updates. Verify one slip creates one ledger row and a bot reply. Retain the old target/secret securely for rollback.

The handler awaits processing before replying; Cloudflare plan CPU limits and Telegram delivery timeouts require live verification. Retry batches are bounded, but each batch may still outlast a web request. Serialization and slip guards remain per-instance; neither this split nor max_connections=1 provides a distributed lock across Vercel/Worker instances. No production cutover is claimed until concurrency and end-to-end checks pass.
