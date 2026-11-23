import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { acquireLock } from './lock.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(await readFile(resolve(root, 'config.json'), 'utf8'));
const statePath = resolve(root, '.auth/browser-state.json');
const release = await acquireLock(resolve(root, '.auth/sync.lock'));
try {
let storageState;
try {
  storageState = JSON.parse(await readFile(statePath, 'utf8'));
} catch {
  storageState = undefined;
}

const browser = await chromium.launch({ channel: 'chrome', headless: false });
const context = await browser.newContext({ storageState, timezoneId: config.timezone, locale: 'th-TH' });
const page = await context.newPage();
try {
  await page.goto(`${config.ccpayBaseUrl}/home`, { waitUntil: 'domcontentloaded' });
  console.log('Log in to CCPay in the opened Chrome window. This script will continue automatically.');
  await page.waitForURL((url) => url.origin === config.ccpayBaseUrl && url.pathname !== '/login', { timeout: 600_000 });
  await page.goto(`${config.ccpayBaseUrl}/reports/daily-close`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { name: 'สรุปปิดรอบ' }).waitFor({ timeout: 30_000 });
  await context.storageState({ path: statePath });
  console.log(`Saved CCPay session to ${statePath}`);
} finally {
  await browser.close();
}
} finally { await release(); }
