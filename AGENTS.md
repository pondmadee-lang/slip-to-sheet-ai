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
- Deposit import filtering, calendar-date parsing and column detection are shared with the generated bookmarklet in `src/lib/backoffice.ts`; grouped summaries retain dates and require a version that supports daily filtering before saving.
- Bookmarklet extraction uses semantic headers and DataTables indexes; remove blank headers only outside DataTables when all body widths prove they are phantom, rejecting ambiguous widths to prevent shifted money/dates.
- Bookmarklet helpers live in browser-safe `backoffice-bookmarklet.js`, imported as functions and raw source; never serialize function.toString() because production minification renames dependencies outside the copied code.
- Pending and floating-deposit validation and N–S row construction are shared in `src/lib/pending.ts` so create and edit cannot diverge; floating deposits reuse the existing account SUMIF rather than overwriting imported deposit totals.
- Column C of daily tabs holds `[BANK] REF:<ref>` (sender bank + slip ref); dedupe matches the `REF:` part.
- New slip images arrive only through Telegram; the gated web app can retry those images by Telegram identifiers and otherwise maintains the sheet.
- Sheet maintenance lives in `src/lib/admin.server.ts`; account edits rewrite only hand-typed U-block columns (U, W, Y, AD, AE, AG) because row 2 holds the array formulas for the block.
- Web app is behind a shared-password gate (`src/lib/gate.functions.ts`): every web server function uses `requireUnlocked` middleware and the root route redirects to `/unlock`; the Telegram webhook is not gated because it verifies Telegram's secret token itself.
- Never write column J of daily tabs (row-2 ARRAYFORMULA spills there); clear cells with values:batchClear, not "", because empty strings still block a spill.
- Daily tabs are named DD/MM/YY (Buddhist year); use `dg`/`isDailyTab` from `ledger.ts` (legacy DDMMYY still accepted) and `rng` encodes "/" so ranges stay valid in URL paths.
- Slip matching takes each account's last 5 digits: KBANK-issued slips show the first 4 of them, other issuers the last 4 (both parties).
- Every Telegram image is logged as text before processing; Slip Log J/K hold chat/file identifiers, not image bytes, so retries work without image storage. Shared downloads live in telegram.server.ts.
- Daily account tables use daily-review.ts to project the sheet's formatted U:AF cells, preserving sheet calculations and row order rather than recomputing balances.
- MasterAccounts is shared on the accounts page; daily-review.ts centralizes text-history deduplication by chat/message and status filtering for consistent review.
- Slip Log column I stores the raw OCR JSON so `repostSlip` can back-fill a missed slip without the photo; `save()` reuses the caller's fresh `loadState` to keep a bot slip at ~2 Sheets calls, and `sheets.server` retries 429/5xx with exponential backoff.
- Monthly aggregation and account/day projections share pure rules in `monthly.ts`; read pending charges from calculated AC in the existing batch and preserve the existing transaction-net definition to avoid quota growth and balance-semantic changes.
- Daily/monthly standalone summaries and exports share `overallNet`/`standaloneSummary` in `monthly.ts`; apply adjustments only after date filtering, outside per-account projections, to prevent double counting and extra Sheet reads.
- Manual credit cuts reuse pending entry validation and standalone markers; import replacement/clearing matches only import-owned rows so manual entries remain intact.
- Imported SOS floating deposits use the existing standalone N–S markers; versioned bookmarklet summaries distinguish them from bank totals, and replacement/clearing recognizes author, type, account and source detail to protect manual rows.
- Separate bookmarklets carry an importGroup; bank deposit saves omit floating amounts and floating-only saves never write account columns, so independently imported groups cannot overwrite each other. Extraction reads only necessary DataTables cells and respects applied source filters to reduce processing.

- Telegram quick text commands were removed; manual entries are made, edited and deleted only on the web /manual page.
- Every row-appending write goes through `serialize` + `claimRow` in sheets.server (re-check free row, write, re-read to confirm) so simultaneous slips cannot overwrite each other; edits/deletes verify the row's author/account/amount first so shifted rows are never changed by mistake.
