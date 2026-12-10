> Preserve published Git history. Do not force push or rewrite commits already pushed.

## Project rules
- Typography uses theme text-size tokens adjusted only by `--font-scale` and `--font-shift` (the Nav Aa control), never root-size changes, so text sizing does not enlarge layout spacing.
- Page decorations use shared PageSticker and LedgerWordmark components in non-interactive, layout-reserved slots so stickers never cover ledger controls or amounts.
- Desktop layout at every width (collapsed breakpoints in `styles.css`); no mobile nav. Logo, tabs and controls share one row; tabs (GlassTabs `.nav-tabs`) fill remaining width and their labels use a container clamp to avoid clipping.
- UI follows the Liquid Glass kit in `src/components/liquid-glass/` (shadcn registry, kept verbatim with `@ts-nocheck`; reinstall with `shadcn@4.24.1`). `ui/button` renders GlassButton (ghost/link stay flat); glass is for controls, panels stay plain surfaces over the `.lg-backdrop` gradients; native fields with `border-input` get the frosted pill style from `styles.css`.
- Bank colours come from `bankClass()` (`src/lib/bankStyle.ts`) and `.bank-*` tokens in `styles.css`; tints are lifted to a readable minimum lightness.
- Accent text and icons on dark surfaces use the `text-primary-soft` token; the deep `--primary` is reserved for fills, so small accent text never drops below readable contrast. Disabled controls swap to `bg-secondary` + `text-muted-foreground` instead of fading to 50% opacity.
- Some directories (e.g. `src/lib`) have their own `AGENTS.md`; read it before editing files there.
- Google Sheet ตารางเทพ is the only datastore (no database); all sheet access goes through `src/lib/sheets.server.ts` using Google Service Account OAuth, so credentials stay server-side.
- For code changes in this project, create or update a PR, pass required checks, merge into `main` using a merge commit, then deploy Vercel and Cloudflare from the merged `main`. The user has authorized this workflow for every PR/deploy. Preserve published history; do not force push, rebase or squash published commits. If a required check blocks merge or deployment, report the exact blocker rather than claiming completion with an unmerged PR.
- OCR uses Gemini API directly; Telegram uses the Bot API directly with an explicit TELEGRAM_WEBHOOK_SECRET. Never log API keys, bot-token URLs or service-account private keys.
- Website hosting is Vercel; Telegram/OCR and slip recovery run in Cloudflare Worker, with Google Sheets as the only datastore (no Supabase). Build the web app with `npm run build` and the API-only Worker with `npm run build:worker`. Web recovery calls use a server-only WORKER_RPC_SECRET after requireUnlocked; Worker must never expose web UI/server-function routes.
- Sheet summary tabs use live formulas, hidden daily helpers and one month selector matching report/extras rules; never write summary totals into account cells, preserving balances.
- Ledger logic (load state, dedupe, save, commands) lives in `src/lib/ledger.server.ts`, shared by web server functions and the Telegram webhook; receipt recovery uses a shared per-slip processing guard, while reference checks run inside the serialized write queue so stale state cannot cause duplicate same-instance writes.
- Pure parsing/matching rules live in `src/lib/ledger.ts` with tests in `ledger.test.ts`.
- Pending N–S construction in `pending.ts` rejects summary-only kinds; summary extras use `summary-extras.server.ts` in a dedicated tab, with per-day/kind replacement and legacy fallback so reimports never double count or write account/pending cells.
- Column C of daily tabs holds `[BANK] REF:<ref>` (sender bank + slip ref); dedupe matches the `REF:` part.
- New slip images arrive only through Telegram; the gated web app can retry those images by Telegram identifiers and otherwise maintains the sheet.
- Sheet maintenance lives in `src/lib/admin.server.ts`; account edits rewrite only hand-typed U-block columns (U, W, Y, AD, AE, AG) because row 2 holds the array formulas for the block.
- Global daily outgoing limits live in `วงเงินบัญชี`, keyed by bank and full account number through account-limits.server.ts; bracket units mean 10,000 baht each. Keep limit metadata out of daily U names and balance/formula cells. Missing brackets never imply a limit.
- Closed accounts live in `บัญชีปิดใช้งาน` through closed-accounts.server.ts. Starting on each recorded closure date, filter their confirmed identities from active account lists and daily AF totals before adding their frozen closing balances exactly once. Preserve historical daily rows/formulas and dates before closure; never store account balances in source code. Daily Excel exports use the same split and combined totals as the home page.
- Restoring a closed account requires a full 6–20 digit account number validated server-side. Keep the original closure record; H/I record the reopening day and full active name. Restore only template/today rows, carry the frozen net into today's W without changing movement/formula columns, and atomically activate U with H/I so active and closed totals never include the same balance twice. Repeated requests must not credit the balance again.
- Account creation uses idempotent `syncAccountToDailyTabs` with serialized claimed U rows and batched D/H/P/Q validation updates; `account-sync.ts` selects existing month-to-date tabs so earlier daily sheets gain new accounts without shifting balances or writing formula columns.
- Web app is behind a shared-password gate (`src/lib/gate.functions.ts`): every web server function uses `requireUnlocked` middleware and the root route redirects to `/unlock`; the Telegram webhook is not gated because it verifies Telegram's secret token itself.
- Never write column J of daily tabs (row-2 ARRAYFORMULA spills there); clear cells with values:batchClear, not "", because empty strings still block a spill.
- Daily tabs are named DD/MM/YY (Buddhist year); use `dg`/`isDailyTab` from `ledger.ts` (legacy DDMMYY still accepted) and `rng` encodes "/" so ranges stay valid in URL paths.
- Slip matching takes each account's last 5 digits: KBANK-issued slips show the first 4 of them, other issuers the last 4 (both parties).
- Every Telegram image is logged as text before processing; Slip Log J/K hold chat/file identifiers, not image bytes, so retries work without image storage. Shared downloads live in telegram.server.ts.
- Daily account tables use daily-review.ts to project the sheet's formatted U:AF cells, preserving sheet calculations and row order rather than recomputing balances.
- Home and monthly pages have no old comparison section; daily-comparison.ts remains the shared tab-range/ISO-date helper used by the received-transfer audit.
- MasterAccounts is shared on the accounts page; daily-review.ts centralizes text-history deduplication by chat/message and status filtering for consistent review.
- CCPay daily-close CSV import runs on the web server (`ccpay-import.server.ts` + pure `ccpay-csv.ts`): 28 withdrawal accounts matched to daily U by full number and name, matched-only negative AE writes with readback, no PC runner or tunnel.
- Monthly outgoing signs are applied only by `monthly-display.ts` in the page and Excel export; leave stored magnitudes and net aggregation unchanged to prevent double-negation.

- Telegram quick text commands were removed; manual entries are made, edited and deleted only on the web /manual page.
- Every row-appending write goes through `serialize` + `claimRow` in sheets.server (re-check free row, write, re-read to confirm) so simultaneous slips cannot overwrite each other; edits/deletes verify the row's author/account/amount first so shifted rows are never changed by mistake.

- Pending-row dropdown in column P reads the helper list in ต้นฉบับ!AJ (ฝากลอย, ตัดเครดิต + accounts); keep AJ free of other data.
- writeRow validates required names against daily U (save passes its loaded set), forces missing names pending, fills I and never writes J; slip readback checks H/I.
