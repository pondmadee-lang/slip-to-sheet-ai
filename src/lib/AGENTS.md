# src/lib rules

Rules for files under `src/lib`; read them before editing a library module.

- Slip Log column I stores raw OCR JSON for `repostSlip`; `save()` reuses account state but freshly checks current/previous daily REF columns inside the row-write queue so stale callers cannot bypass dedupe in one instance; `sheets.server` retries 429/5xx with exponential backoff.
- Monthly aggregation and account/day projections share pure rules in `monthly.ts`; read pending charges from calculated AC in the existing batch and preserve the existing transaction-net definition to avoid quota growth and balance-semantic changes.
- The monthly page and Excel share presentation-only daily/month totals from `monthly-report.ts`, merging summary extras and signed charges without changing stored aggregation.
- Deposit time/status/bonus filtering is a self-contained pure function in backoffice.ts embedded in the deposit bookmarklet and reused on paste; dated summaries reject a different destination day to prevent cross-day imports.
- One-click WingClub bookmarklets capture with those same filters and post only to a same-origin `/bo-push` popup. The popup uses the existing unlocked session; `pushDirectImport` writes matched-only AD or negative AE for the transactions' own day tab, plus the current floating, credit-cut and cross-day side writes. The bookmarklet holds no password or token.
- Receipt auditing is read-only: received-audit.ts checks SUMIFS eligibility and X totals; explicit batched A:L/U:X reads avoid quota growth.
- Cross-day pending uses stable reference/transfer-day keys with legacy-key recognition; serialized claimed N:S writes open before completion and close only on the imported completion day to prevent early negatives and reimport duplicates.
- Auto slip backlog retry runs after successful webhook OCR and on demand through slip.functions; confirmed OCR failures and received receipts are eligible independent of receipt timestamps. Webhook and repost share per-chat/message processing guards so a live same-instance handler cannot be retried. Serialized REF checks remain the final write defense. Batches are bounded, one pass per instance, stopping on AI errors; no cross-instance lease is claimed.
