# ปิดยอดรายวัน

`/daily-closing` displays the selected day's formatted U:AF account projection, excluding accounts closed on that day through the existing registry. Import deposit/withdrawal and carry-forward controls moved here from Home. Carry-forward retains its existing meaning: previous daily AF → selected daily W, with confirmation before replacement.

The separate balance bot accepts one account screenshot per message with an explicit closing date in its caption, for example `ปิดยอด 02/11/69`. Gregorian/full Buddhist dates are also supported. Sending after midnight does not change the selected closing day. Take screenshots after the last transaction. Screenshots are evidence of their capture time, not independently authenticated bank statements.

Results: green = zero difference in integer satang; red = nonzero bank-minus-sheet difference; yellow = unreadable/uncertain identity, missing amount, or invalid sheet balance. Gray means no screenshot received. Unmatched images appear in a yellow queue; they cannot be assigned to an account by guesswork. Bank + visible account positions must match uniquely. Newest message timestamp wins per account/day; stale screenshots cannot displace newer ones due to OCR completion order. The page re-evaluates against current sheet AF on refresh (60 seconds), so it is a reconciliation view, not an immutable close/lock operation.

Text-only image receipt and OCR results are appended to `ตรวจยอดปิดรายวัน` (created on first receipt). Telegram chat/message/file IDs are retained, no image bytes. No daily balance or transaction cells are changed by the balance webhook. Duplicate messages are skipped after completion; failed reads can be resubmitted as a new message. Same-instance guards plus serialized claimed writes are used; no cross-instance exactly-once guarantee is claimed.

## Activation

Configure these **new Worker secrets**, without changing the original slip bot secrets:

- `BALANCE_TELEGRAM_BOT_TOKEN`: fresh token for the new bot (rotate any token exposed in chat).
- `BALANCE_TELEGRAM_WEBHOOK_SECRET`: independent random secret.
- `BALANCE_TELEGRAM_CHAT_ID`: exact allowed group ID, including negative sign.

Existing `GEMINI_API_KEY` and Google service-account credentials are reused server-side. Register the new bot webhook at `/api/public/telegram/balance-webhook` with the matching `secret_token`, `allowed_updates: ["message"]`, and `max_connections: 1`. Restricting the accepted group is mandatory; unconfigured requests fail closed. Configure the bot's group privacy/permissions to receive employee photos. Never print token URLs or credentials.

Before claiming operational readiness: send one authorized real photo into the new group and verify the text log, matching date/account, page status, and bot reply. Test mismatch and unreadable images too. Do not post test messages to an employee group without explicit authorization. Deployment alone does not activate the new bot.

References: [Telegram webhook API](https://core.telegram.org/bots/api#setwebhook), [Gemini image input](https://ai.google.dev/gemini-api/docs/image-understanding).
