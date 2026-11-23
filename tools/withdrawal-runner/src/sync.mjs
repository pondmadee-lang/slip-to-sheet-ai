import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { fetchDailyClose } from './ccpay.mjs';
import { buildPlan, previousBangkokDay, sheetTabName } from './lib.mjs';
import { fetchSheetRows, writeAndVerifyUpdates } from './sheets.mjs';
import { acquireLock } from './lock.mjs';
import { DEPOSIT_PENDING_MESSAGE, runDepositSync } from './deposits.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export async function runSync({ day = previousBangkokDay(), dryRun = false, kind = 'withdraw' } = {}) {
if (kind !== 'withdraw' && kind !== 'both') throw new Error('Invalid sync kind');
const config = JSON.parse(await readFile(resolve(root, 'config.json'), 'utf8'));
if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('--day must use YYYY-MM-DD');
const tabName = sheetTabName(day);
const statePath = resolve(root, '.auth/browser-state.json');
const release = await acquireLock(resolve(root, '.auth/sync.lock'));
try {
await mkdir(resolve(root, '.logs'), { recursive: true });

const report = {
  status: 'started', mode: dryRun ? 'dry-run' : 'write', day, tabName,
  startedAt: new Date().toISOString(), teamName: config.teamName,
};
let browser;
try {
  const state = JSON.parse(await readFile(statePath, 'utf8'));
  browser = await chromium.launch({ channel: 'chrome', headless: config.headless });
  const context = await browser.newContext({
    storageState: state,
    timezoneId: config.timezone,
    locale: 'th-TH',
    viewport: { width: 1440, height: 1000 },
  });
  const ccpayPage = await context.newPage();
  const dailyClose = await fetchDailyClose(ccpayPage, config, day);
  const rows = await fetchSheetRows(config, tabName);
  const plan = buildPlan(dailyClose.accounts, rows, config);
  Object.assign(report, {
    ccpayDay: dailyClose.day,
    matchedAccounts: plan.updates.length,
    changedAccounts: plan.updates.filter((update) => update.changed).length,
    otherSheetAccountsNotInCcpay: plan.missingInCcpay.length,
    totalAmount: plan.total,
    updates: plan.updates,
    missingInCcpay: plan.missingInCcpay,
  });

  console.log(`Day: ${day} | Sheet: ${tabName} | Mode: ${report.mode}`);
  console.log(`Matched: ${plan.updates.length} accounts | Changed: ${report.changedAccounts} | Total: ${plan.total.toFixed(2)} THB`);
  for (const update of plan.updates) {
    console.log(`${update.cell} ${update.accountNumber} ${update.sheetName}: ${update.amount.toFixed(2)} (was ${update.previousValue || 'blank'})`);
  }

  if (!dryRun) {
    const sheetPage = await context.newPage();
    report.verifiedUpdates = await writeAndVerifyUpdates(sheetPage, config, tabName, plan.updates);
    console.log(`Verified ${report.verifiedUpdates.length} cells in ${tabName}.`);
  }

  await context.storageState({ path: statePath });
  report.status = dryRun ? 'dry-run-ok' : 'success';
  report.finishedAt = new Date().toISOString();
  const withdrawal = {
    tabName,
    matchedAccounts: report.matchedAccounts,
    changedAccounts: report.changedAccounts,
    otherSheetAccountsNotInCcpay: report.otherSheetAccountsNotInCcpay,
    totalAmount: report.totalAmount,
  };
  if (kind === 'both') {
    try {
      report.deposit = await runDepositSync({ browser, day, rows, config });
      console.log(`Deposit verification: ${report.deposit.matchedAccounts} accounts | Changed: ${report.deposit.changedAccounts} | Total: ${report.deposit.totalAmount.toFixed(2)} THB | AD not written`);
    } catch (error) {
      report.deposit = { status: 'pending', message: DEPOSIT_PENDING_MESSAGE };
      report.depositError = error.stack || String(error);
      console.error('Deposit verification unavailable; AD was not written. See latest-combined.json.');
    }
    report.combinedStatus = report.deposit.status === 'success' ? report.status : 'partial';
    await writeFile(resolve(root, '.logs/latest-combined.json'), JSON.stringify(report, null, 2));
    return { kind, withdrawal, deposit: report.deposit, tabName };
  }
  await writeFile(resolve(root, '.logs/latest.json'), JSON.stringify(report, null, 2));
  await writeFile(resolve(root, `.logs/${report.status}-${day}.json`), JSON.stringify(report, null, 2));
  return report;
} catch (error) {
  report.status = 'error';
  report.error = error.stack || String(error);
  report.finishedAt = new Date().toISOString();
  await writeFile(resolve(root, '.logs/latest.json'), JSON.stringify(report, null, 2));
  throw error;
} finally {
  await browser?.close();
}
} finally { await release(); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  try {
    await runSync({ dryRun: args.includes('--dry-run'), day: args.find((arg) => arg.startsWith('--day='))?.slice(6) || previousBangkokDay() });
  } catch (error) { console.error(error); process.exitCode = 1; }
}
