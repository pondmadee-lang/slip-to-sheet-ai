# Account movement limits

On `/accounts`, choose **นำเข้าวงเงิน**, select a JSON/TXT file or paste the account JSON, review the matched and unconfigured accounts, then choose **บันทึกวงเงิน**.

The import reads `data[].bankname`, `bankaccount` (as a string), and `realname`. Only a number in parentheses at the end of the name is a limit. Each unit equals 10,000 baht: `(1)` = 10,000, `(10)` = 100,000, `(200)` = 2,000,000. Spaces inside parentheses are accepted. Missing parentheses leave existing limits unchanged; no amount is inferred from the balance or a trailing digit.

Matching uses the bank and full account number against `ต้นฉบับ`. Leading zeroes are preserved. Unmatched accounts or conflicting duplicate limits prevent the import. Only identity/limit fields are sent to the server; balance and login fields from a source payload are excluded.

Limits are stored in the dedicated `วงเงินบัญชี` tab through the existing server-side Sheets gateway. Reimporting updates the same accounts, rather than adding duplicate rows. The existing daily account names, balances, transaction rows, and formulas are unchanged.

The accounts table and its monitor cards show the daily limit and today's outgoing usage (transfers plus cash withdrawals, as positive magnitudes). Cards show the remaining limit, a bounded progress bar, and an over-limit amount. This is a display for monitoring, not a restriction on recording transactions. The accounts view refreshes every 60 seconds while open.

Validation: `npm test`, `npx tsc --noEmit`, and `npm run build`. Tests cover unit conversion, missing/invalid limits, leading-zero account identity, conflicting duplicates, idempotent persistence, readback failure, and card states.
