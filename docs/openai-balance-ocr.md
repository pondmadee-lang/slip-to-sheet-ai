# OpenAI balance OCR

Only the balance bot supports `BALANCE_OCR_PROVIDER=openai`; absent this explicit
setting, its existing Gemini reader remains active. Transfer-slip OCR is unchanged.
Store `OPENAI_API_KEY` in Worker secrets, never Vercel client variables or Git.
`OPENAI_BALANCE_MODEL` defaults to `gpt-6.1-terra`. Requests use Responses API,
strict JSON, `store:false`, no tools, a 45-second timeout and 1,200 output tokens.
Do not automatically fall back between providers or repeat paid calls on errors.

For evaluation without changing the live bot or writing Sheets, temporarily set
`OPENAI_BALANCE_TEST_SECRET` and POST a JPEG/PNG/WebP to
`/api/internal/openai-balance-test` with Bearer authorization and optional
`X-Balance-Bank: SCB`. This route explicitly selects OpenAI, including while the
live balance bot still uses Gemini. Remove the diagnostic secret after evaluation;
the endpoint then returns 404. Never expose the API key in diagnostics or logs.

Model/key access and real-image accuracy must be checked before switching the live
provider. Credit expiration and API key expiration are independent.
