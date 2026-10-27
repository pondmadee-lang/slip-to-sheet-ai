# Cloudflare Workers deployment

This branch supersedes the Vercel hosting target at the user's request. Direct Gemini, Google Sheets OAuth and Telegram integrations remain unchanged. The workbook remains the only datastore.

- Build: `npm ci` then `npm run build` (Nitro `cloudflare_module`).
- Validate: `npx wrangler deploy --dry-run --config wrangler.jsonc`.
- Deploy: `npx wrangler deploy --config wrangler.jsonc`.
- Node compatibility supports Google Auth library. Static assets and the original font are served from `.output/public` via `ASSETS`.
- Worker Secrets: `GEMINI_API_KEY`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `SESSION_SECRET`, `APP_PASSWORD`, `GOOGLE_SERVICE_ACCOUNT_JSON`. Never commit values or log secret-bearing URLs. `keep_vars` preserves dashboard variables.
- Shared links do not replace API authentication for writes: add the service-account email as Editor on the existing workbook, then store its JSON as a Worker Secret. Do not broaden link sharing.
- Live URL: https://slip-to-sheet-ai.pondmadee.workers.dev

The initial Worker has Gemini/Telegram secrets and generated session/webhook secrets. Google service-account configuration and app password remain required. Key validity and live integrations have not been verified. The Telegram webhook is unchanged; neither Lovable nor Vercel has been removed.

Before cutover, verify the gate, account/Monitor Bank reads, a reversible Sheets write and real OCR. Set Telegram webhook to the final Workers URL plus `/api/public/telegram/webhook` with the Worker webhook secret, `max_connections=1`, and no dropped updates. Existing guards are per-instance; single-connection Telegram delivery is not a distributed lock for manual writes. Preserve the old webhook target until the new path is verified end to end.
