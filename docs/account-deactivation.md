# Internal account deactivation

On `/accounts`, **ปิดใช้งาน** opens a confirmation showing the account and its
current net. Confirming moves the account to **บัญชีปิดใช้งาน**. It does not close
a real bank account or delete daily rows, mappings, movements, or formulas.

The POST server function uses the existing unlocked-session gate. The server
reads today's account identity and AF balance fresh, rejects ambiguous rows or
formula errors, compares the displayed balance, and checks the snapshot again
immediately before writing. Only one A:I registry row is appended using RAW
values. Repeated requests for an already closed account do not append again.
The existing daily-summary logic replaces its active AF contribution with the
frozen balance exactly once. Historical days before closure retain their rows.

Reclosing a restored account appends a new period in the existing nine columns;
earlier records remain unchanged. Restoration selects the explicit `closedOn`
period. Older clients may restore an unambiguous single period, but must refresh
if more than one exists. Overlapping periods are rejected.

## Boundaries and release order

- No sheet migration, new columns, access changes, credentials, or bank APIs.
- Today's tab and the existing A:I registry must exist; this action will not
  create them. Missing/invalid metadata is a visible error, not an inferred balance.
- Registry dates are day-granularity. A second closure with the same closure date
  is rejected after reopening; use the next day. Timestamp-level cycles need a
  separately reviewed ledger format change.
- The existing sheet serialization is process-local. Fresh checks detect changes
  before writing, but Sheets offers no cross-service compare-and-swap guarantee;
  avoid manual/concurrent account edits during confirmation.
- Deploy the compatible **Cloudflare receiver and Vercel app** together before
  using multi-period records. Both read this shared registry parser. An older
  receiver rejects multiple periods as conflicting duplicate account metadata.
  Do not test deployment by closing a production account or sending a transaction.

Validation uses mocked Sheets, fixture accounts, session-gate tests, a local UI
preview, typecheck, the web build, and a Worker bundle dry run. No live financial
records are used in tests.
