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
- Typography scales only through theme text-size tokens — now each token is multiplied by the user-controlled `--font-scale` var (saved in localStorage `tt-font-scale`, control in Nav) — never root-size changes, so readability adjustments do not enlarge every spacing and layout dimension.
- Page decorations use shared PageSticker and LedgerWordmark components in non-interactive, layout-reserved slots so stickers never cover ledger controls or amounts.
- Google Sheet ตารางเทพ is the only datastore (no database); all sheet access goes through `src/lib/sheets.server.ts` via the connector gateway, so credentials stay server-side.
- Ledger logic (load state, dedupe, save, commands) lives in `src/lib/ledger.server.ts`, shared by web server functions and the Telegram webhook so both behave identically.
- Pure parsing/matching rules live in `src/lib/ledger.ts` with tests in `ledger.test.ts`.
- Pending and floating-deposit validation and N–S row construction are shared in `src/lib/pending.ts` so create and edit cannot diverge; floating deposits reuse the existing account SUMIF rather than overwriting imported deposit totals.
- Column C of daily tabs holds `[BANK] REF:<ref>` (sender bank + slip ref); dedupe matches the `REF:` part.
- New slip images arrive only through Telegram; the gated web app can retry those images by Telegram identifiers and otherwise maintains the sheet.
- Sheet maintenance lives in `src/lib/admin.server.ts`; account edits rewrite only hand-typed U-block columns (U, W, Y, AD, AE, AG) because row 2 holds the array formulas for the block.
- Account creation uses idempotent `syncAccountToDailyTabs` with serialized claimed U rows and batched D/H/P/Q validation updates; `account-sync.ts` selects existing month-to-date tabs so earlier daily sheets gain new accounts without shifting balances or writing formula columns.
- Web app is behind a shared-password gate (`src/lib/gate.functions.ts`): every web server function uses `requireUnlocked` middleware and the root route redirects to `/unlock`; the Telegram webhook is not gated because it verifies Telegram's secret token itself.
- Never write column J of daily tabs (row-2 ARRAYFORMULA spills there); clear cells with values:batchClear, not "", because empty strings still block a spill.
- Daily tabs are named DD/MM/YY (Buddhist year); use `dg`/`isDailyTab` from `ledger.ts` (legacy DDMMYY still accepted) and `rng` encodes "/" so ranges stay valid in URL paths.
- Slip matching takes each account's last 5 digits: KBANK-issued slips show the first 4 of them, other issuers the last 4 (both parties).
- Every Telegram image is logged as text before processing; Slip Log J/K hold chat/file identifiers, not image bytes, so retries work without image storage. Shared downloads live in telegram.server.ts.
- Daily account tables use daily-review.ts to project the sheet's formatted U:AF cells, preserving sheet calculations and row order rather than recomputing balances.
- Home custom range comparisons use daily-comparison.ts to sum AF-based daily projections and load existing daySummary queries only on explicit comparison, reusing cached days to avoid extra Sheets reads and preserve home net semantics.
- MasterAccounts is shared on the accounts page; daily-review.ts centralizes text-history deduplication by chat/message and status filtering for consistent review.
- Slip Log column I stores the raw OCR JSON so `repostSlip` can back-fill a missed slip without the photo; `save()` reuses the caller's fresh `loadState` to keep a bot slip at ~2 Sheets calls, and `sheets.server` retries 429/5xx with exponential backoff.
- Monthly aggregation and account/day projections share pure rules in `monthly.ts`; read pending charges from calculated AC in the existing batch and preserve the existing transaction-net definition to avoid quota growth and balance-semantic changes.
- Monthly outgoing signs are applied only by `monthly-display.ts` in the page and Excel export; leave stored magnitudes and net aggregation unchanged to prevent double-negation.

- Telegram quick text commands were removed; manual entries are made, edited and deleted only on the web /manual page.
- Every row-appending write goes through `serialize` + `claimRow` in sheets.server (re-check free row, write, re-read to confirm) so simultaneous slips cannot overwrite each other; edits/deletes verify the row's author/account/amount first so shifted rows are never changed by mistake.

- Deposit time/status/bonus filtering is a self-contained pure function in backoffice.ts embedded in the deposit bookmarklet and reused on paste; dated summaries reject a different destination day to prevent cross-day imports.
- Pending-row dropdown in column P reads the helper list in ต้นฉบับ!AJ (ฝากลอย, ตัดเครดิต + accounts); keep AJ free of other data.
- Historical receipt auditing is read-only, uses received-audit.ts for exact daily SUMIFS eligibility and X reconciliation, and batches full A:L/U:X reads only on explicit requests to avoid hidden writes and quota growth.
