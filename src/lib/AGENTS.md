# src/lib rules

Rules for files under `src/lib`; read them before editing a library module.

- Slip Log column I stores raw OCR JSON for `repostSlip`; `save()` reuses account state but freshly checks current/previous daily REF columns inside the row-write queue so stale callers cannot bypass dedupe in one instance; `sheets.server` retries 429/5xx with exponential backoff.
- Monthly aggregation and account/day projections share pure rules in `monthly.ts`; read pending charges from calculated AC in the existing batch and preserve the existing transaction-net definition to avoid quota growth and balance-semantic changes.
- The monthly page and Excel share presentation-only daily/month totals from `monthly-report.ts`, merging summary extras and signed charges without changing stored aggregation.
- Deposit time/status/bonus filtering is a self-contained pure function in backoffice.ts embedded in the deposit bookmarklet and reused on paste; dated summaries reject a different destination day to prevent cross-day imports.
- Receipt auditing is read-only: received-audit.ts checks SUMIFS eligibility and X totals; explicit batched A:L/U:X reads avoid quota growth.
- Cross-day pending uses stable reference/transfer-day keys with legacy-key recognition; serialized claimed N:S writes open before completion and close only on the imported completion day to prevent early negatives and reimport duplicates.
- Auto slip backlog retry runs after successful webhook OCR and on demand through slip.functions; only confirmed OCR failures are eligible, never latest รับรูป (also rejected by direct repostSlip), because the original handler may still be reading. Batches are bounded, one pass per instance, stopping on AI errors; no cross-instance lease is claimed.
