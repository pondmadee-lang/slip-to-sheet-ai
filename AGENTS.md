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
- Slip references are stored as `REF:<ref>` in column C for duplicate detection.
