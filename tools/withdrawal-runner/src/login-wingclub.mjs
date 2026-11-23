import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { acquireLock } from './lock.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(await readFile(resolve(root, 'config.json'), 'utf8'));
const baseUrl = new URL(config.wingclubBaseUrl).origin;
const statePath = resolve(root, '.auth/wingclub-state.json');
const release = await acquireLock(resolve(root, '.auth/sync.lock'));
try {
  let storageState;
  try { storageState = JSON.parse(await readFile(statePath, 'utf8')); } catch { storageState = undefined; }

  const browser = await chromium.launch({ channel: 'chrome', headless: false });
  const userAgent = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${browser.version()} Safari/537.36`;
  const context = await browser.newContext({ storageState, timezoneId: config.timezone, locale: 'th-TH', userAgent });
  const page = await context.newPage();
  try {
    await page.goto(`${baseUrl}/amb/summary/credit`, { waitUntil: 'domcontentloaded' });
    console.log('Log in to WingClub and complete 2FA in the opened Chrome window. Credentials and OTP are not stored by this script.');
    await page.waitForURL((url) => url.origin === baseUrl && url.pathname.startsWith('/amb/'), { timeout: 600_000 });
    await page.goto(`${baseUrl}/amb/summary/credit`, { waitUntil: 'domcontentloaded' });
    await page.locator('#datetimeform').waitFor({ state: 'visible', timeout: 30_000 });
    const state = await context.storageState();
    const host = new URL(baseUrl).hostname;
    state.cookies = state.cookies.filter((cookie) => {
      const domain = cookie.domain.replace(/^\./, '');
      return host === domain || host.endsWith(`.${domain}`);
    });
    state.origins = state.origins.filter((origin) => origin.origin === baseUrl);
    await writeFile(statePath, `${JSON.stringify(state, null, 2)}\n`);
    console.log(`Saved WingClub session to ${statePath}`);
  } finally {
    await browser.close();
  }
} finally { await release(); }