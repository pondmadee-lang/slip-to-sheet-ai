# Account movement limits

On `/accounts`, choose **นำเข้าวงเงิน**, select a JSON/TXT file or paste the account JSON, review the matched and unconfigured accounts, then choose **บันทึกวงเงิน**.

For a single account, choose **แก้ไข** and enter **วงเงินต่อวัน (บาท)**. The form prefills the current limit; the entered value replaces the total daily limit (not an increment). Leaving it blank preserves the existing limit. A full account number is required. Limit-only edits update the same metadata tab without rewriting daily account cells. Monitor Bank and the account table use the saved limit after refresh.

The import reads `data[].bankname`, `bankaccount` (as a string), and `realname`. Only a number in parentheses at the end of the name is a limit. Each unit equals 10,000 baht: `(1)` = 10,000, `(10)` = 100,000, `(200)` = 2,000,000. Spaces inside parentheses are accepted. Missing parentheses leave existing limits unchanged; no amount is inferred from the balance or a trailing digit.

Matching uses the bank and full account number against `ต้นฉบับ`. Leading zeroes are preserved. Unmatched accounts or conflicting duplicate limits prevent the import. Only identity/limit fields are sent to the server; balance and login fields from a source payload are excluded.

Limits are stored in the dedicated `วงเงินบัญชี` tab through the existing server-side Sheets gateway. Reimporting updates the same accounts, rather than adding duplicate rows. The existing daily account names, balances, transaction rows, and formulas are unchanged.

The accounts table shows the daily limit and today's outgoing usage (transfers plus cash withdrawals, as positive magnitudes). The separate **Monitor Bank** main menu at `/monitor-bank` shows monitor cards with remaining limits, percentage used, a bounded progress bar, and over-limit amounts. Cards sort by utilization descending, including ratios above 100%; unconfigured limits follow configured accounts. Ties use remaining allowance then sheet row. Bank/activity filters preserve this order. Both views refresh every 60 seconds while open. This display does not restrict recording transactions.

Validation: `npm test`, `npx tsc --noEmit`, and `npm run build`. Tests cover unit conversion, missing/invalid limits, leading-zero account identity, conflicting duplicates, idempotent persistence, readback failure, and card states.
