<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

## Project rules
- Google Sheet ตารางเทพ is the only datastore (no database); all sheet access goes through `src/lib/sheets.server.ts` via the connector gateway, so credentials stay server-side.
- Ledger logic (load state, dedupe, save, commands) lives in `src/lib/ledger.server.ts`, shared by web server functions and the Telegram webhook so both behave identically.
- Pure parsing/matching rules live in `src/lib/ledger.ts` with tests in `ledger.test.ts`.
- Column C of daily tabs holds `[BANK] REF:<ref>` (sender bank + slip ref); dedupe matches the `REF:` part.
- Slip scanning happens only through the Telegram bot; the web app is for sheet maintenance (accounts, monthly summary, formula repair).
- Sheet maintenance lives in `src/lib/admin.server.ts`; account edits rewrite only hand-typed U-block columns (U, W, Y, AD, AE, AG) because row 2 holds the array formulas for the block.
- Web app is behind a shared-password gate (`src/lib/gate.functions.ts`): every web server function uses `requireUnlocked` middleware and the root route redirects to `/unlock`; the Telegram webhook is not gated because it verifies Telegram's secret token itself.
- Never write column J of daily tabs (row-2 ARRAYFORMULA spills there); clear cells with values:batchClear, not "", because empty strings still block a spill.
- Daily tabs are named DD/MM/YY (Buddhist year); use `dg`/`isDailyTab` from `ledger.ts` (legacy DDMMYY still accepted) and `rng` encodes "/" so ranges stay valid in URL paths.
- Slip matching takes each account's last 5 digits: KBANK-issued slips show the first 4 of them, other issuers the last 4 (both parties); quick commands always use the last 4.
- Every photo the Telegram bot receives is appended to the "Slip Log" tab (via logSlip); the web 'missing slips' check compares that log with daily-tab REFs, because Telegram offers no chat history to bots.
- Slip Log column I stores the raw OCR JSON so `repostSlip` can back-fill a missed slip without the photo; `save()` reuses the caller's fresh `loadState` to keep a bot slip at ~2 Sheets calls, and `sheets.server` retries 429/5xx with exponential backoff.
