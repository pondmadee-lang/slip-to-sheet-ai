- [x] Remove receipt recovery waiting period; retain shared webhook/retry processing guard and serialized REF dedupe; 55 related tests pass including zero-minute recovery, build OK. No live Telegram check or publishing performed.
- [x] Prevent backlog/direct retries of active รับรูป receipts; freshly recheck REF inside the instance write queue. Four regressions reproduced before fix, 52 related tests pass, build OK; no live sheet mutations. Cross-instance atomic uniqueness is not provided by Google Sheets.
- [x] Support provisional cross-day pending and close only when completion day is imported; 43 tests passed, unlocked pending-only import preview verified, existing sheet entries read without live mutations.
- [x] Add three live Google Sheet summary tabs: merged deposit/withdraw/profit, signed pending plus fees, and cash; source totals and month selection verified.
- [x] Restyle main Google Sheet tables and template; source transactions and balances confirmed unchanged.
- [x] Rename daily tabs to DD/MM/YY from day 1
- [x] Replace old ตารางเทพ heading with the new wordmark, use rounded Thai headings, and scatter stickers on every page; verified all six pages unlocked without errors.
- [x] Add gentle floating animation only to home cats, respecting reduced motion; verified title spacing and no overflow at 320, 390 and 901px.
- [x] Home page: per-account in/out/fee summary for daily tab
- [x] Summary: add deposit/withdraw/cash columns
- [x] Unknown dropdown account → save with status รอตรวจ
- [x] Full-width daily table matching sheet; relocate controls and Master accounts; remove totals and command box
- [x] Text-only daily slip history and retry original Telegram images without image storage
- [x] Move deposit/withdraw fetch onto the home page as "ดึงยอดรายการฝาก - ถอน"; drop the /import route
- [x] Review warnings excluding negative balances; 45 tests and signed-in page verification
- [ ] Live Telegram retry verification — requires publishing and a new failed slip with Telegram identifiers
- [x] Complete monthly per-account, category, and daily summaries including pending charges and matching Excel export; verified signed-in against real sheet data
- [x] Update daily sheets 14–16 from the supplied source spreadsheet: appended 44 transactions and 38 pending rows, updated balance/deposit/withdraw inputs; verified all writes, original transactions, formulas, and signed-in daily pages
- [x] Resolve 8 existing transactions whose account differs from source (14th: 4; 15th: 3; 16th: 1) — user confirmed seven source accounts as สุกัญญา SCB and one destination as อัมรินทร์ KBANK; updated only eight account cells and verified readback, preserving times, amounts, references, and adjacent row 42
- [x] Remove Telegram quick commands; edit/delete for manual entries; collision-safe row writes
- [x] Preserve signed pending amounts when adding/editing and monthly totals; inspected AC/AF formulas in template and daily tabs, verified signed-in create/edit/delete with temporary values, 57 tests passed
- [x] Add manual floating deposits with positive-only amounts; 13 relevant tests passed, unlocked UI create/edit/delete readback verified and temporary entry removed

- [x] Filter deposit imports by เวลาเติม calendar day, completed status and no bonuses; 19 related tests and actual browser bookmark extraction passed; no sheet totals changed.
- [x] Separate "ฝากลอย SOS" import (completed, no bank account, by เวลาเติม) independent of the normal deposit button
- [x] ตัดเครดิต: manual add/edit/delete; floating + credit cut shown and included in daily/monthly net
- [x] Color every money amount by sign: positive green, negative red, zero white; verified on home, monthly, manual, accounts pages
- [x] Add date-range option on daily/monthly summary pages to compare ยอดโอนลอย, ยอดตัดเครดิต and ยอดสุทธิรวม between ranges; 73 tests and browser verification
- [x] Add custom date ranges A/B on home with floating, credit-cut and combined daily-net comparisons; inclusive/cross-month tests, 77 tests passed, unlocked real-sheet comparison and mobile layout verified
- [x] Replace nav icon with the uploaded Wink Club logo (+15%), enlarge the ตารางเทพ title +20%, set favicon, and make the logo link to the Google Sheet.
- [x] Drop the navy tint from every surface (background, cards, borders, labels) to a solid-black neutral scale, leaving the red nav labels, mint and bank colors untouched; verified unlocked desktop and mobile with no page errors.
- [x] Audit black-background text contrast on all six pages and import/manual/selected states; add exactly 5 pt through typography tokens, improve muted/nav/delete/bank contrast, and verify 1280/390/320px without page overflow or runtime errors.
- [x] Monthly summary table: keep account names on one line, font −1 pt; build and 77 tests pass
- [x] Add on-page font-size control (Aa button in nav; เล็กลง/ปกติ/ใหญ่ขึ้น/ใหญ่มาก), scaled through --font-scale typography tokens only
- [x] Monthly summary: merge deposit+floating and withdraw+credit-cut, show profit (ฝากรวม − ถอนรวม) across cards, tables, comparison and Excel; tsgo clean, 77 tests pass, build OK
- [x] Show credit cut as green "+" in the withdraw card note and daily credit-cut listing
- [x] Remove the ผลกำไร card/column/row and its Excel column after user review (keep the deposit/withdraw merges)
- [x] Account form: offer every Thai bank in the bank picker
- [x] Sheet: P/Q dropdowns include ฝากลอย and ตัดเครดิต on template and daily tabs
- [x] Add สราวุธ GSB 020492724503 to current-month daily tabs through today and dropdowns; automatic account-add synchronization implemented, 12 relevant tests passed, existing U:AH rows unchanged, repeat sync created no duplicates, real-sheet October 1 table verified unlocked
- [x] Monthly summary: outgoing categories negative, incoming positive, signed pending preserved across summaries/comparison/Excel without changing calculations; 25 tests passed, unlocked real-sheet totals and category/comparison views verified
- [x] Add read-only historical report with date range and Excel; verified real-sheet October 1–17 report (8 excluded receipts on the 17th), no historical writes.
- [x] Remove background from existing red navigation labels; original red banner preserved and verified on the page.
- [x] Guard writeRow against blank/conflicting incoming transfer I; slip readback verifies H/I; tests verify I214 payload and never writing J.
- [x] Validate dropdown names for app writes; missing names remain pending. Checked 21 daily/template formulas, filled 8 historical I cells, verified 160000 credited and unlocked audit shows zero omissions through October 17.
- [ ] Force invalid direct Google Sheet edits to pending — requires an installed Google Apps Script edit trigger; app validation does not run on direct sheet edits.
- [x] Store new floating/credit-cut imports as summary-only totals, remove manual options, preserve historical totals via read fallback, and annotate deposit/withdraw components; 39 tests and unlocked real-sheet October 16 summaries verified. Historical N:S rows were not changed.

- [x] Remove the home page comparison section (range button, other-day picker and result table); monthly page keeps its own comparison; daily-comparison.ts retained for the received-transfer audit
- [x] Colour account fields, bank pills, tables and the slip-mapping page with each bank brand colour (bankStyle covers all 16 banks)
- [x] Replace monthly page with daily/monthly merged deposit-withdraw-profit, combined fees and signed pending, and cash withdrawal totals; 34 tests passed, real-sheet daily sums/profit/date selection/Excel download and mobile width verified, no page errors.

- [x] Add a "-2 pt / +2 pt" text-size option to the Aa control (--font-shift, localStorage tt-font-shift); measured exactly -2pt on body/.text-sm/.text-xs/nav title and kept after reload
- [x] Raise the background pattern (3x brighter diamond asset, 22% overlay); verified visible with all text readable

- [x] Replace the site background with the uploaded red-eyes image (bg-eyes.png) on login and every page
- [x] Make the whole web app render at desktop size everywhere (no mobile-narrow layout)
- [x] Change the login (/unlock) theme accent from orange to red, including everything inside the login card
- [x] Keep the header nav as one horizontal row at every width (no wrapping, no overlap on the title)
- [x] Move the sultan-cat sticker to the top of the login card (/unlock)

- [x] Apply the deep vivid red accent site-wide (buttons, nav, glows, rings) while keeping green positive / warm-red negative / white zero amounts distinct and readable; delete fills use the darker danger surface for readable labels

- [x] สแดงสดเขมทั่่งเว็บ: จก/สดขึ้่นทัวแอป (คงสีเขียว-แดงของยอดเงิน)
- [x] พื้่นหลังใหม: กรอบ neon แดง (src/assets/bg-frame.png) หนัวขอบจอทุกหน้า + nav ทังแถวพอดีกับจอ 928

- [x] Background set to plain solid black on every page (no photo, frame or grid) per the all-black reference the user sent; verified no background image is requested and all text stays readable

- [x] Turned the last orange colours (negative money amount, danger fill, dark tints, chart/gold accents) into the brand red while keeping green positive and white zero; verified no orange remains on the login page or header
- [x] Rebuilt the header as one row — logo, title, the five menu tabs, the text-size control and the lock button share a single line; tab labels scale with a window clamp so all five always fit (16px at 928px wide, 18px on a wide screen), and the logo was enlarged with a red glow
- [x] Auto-retry OCR-failed slips after gateway recovery (webhook-chained, bounded batch, circuit breaker)
- [x] Remove cross-day pending import: bookmarklets, popup, home import and `addCrossDayPending` no longer capture or write unfinished/cross-day transfers (N:S); existing sheet rows are untouched; 488 tests, tsc, build and worker build pass.
