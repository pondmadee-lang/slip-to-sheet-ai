import { parseCsv } from './lib.mjs';

export async function fetchSheetRows(config, tabName) {
  const query = new URLSearchParams({ tqx: 'out:csv', sheet: tabName });
  const url = `https://docs.google.com/spreadsheets/d/${config.spreadsheetId}/gviz/tq?${query}`;
  const response = await fetch(url);
  const text = await response.text();
  if (!response.ok || /googlevisualization\.Query\.setResponse|Invalid query|ไม่พบ/.test(text)) {
    throw new Error(`Cannot read sheet tab ${tabName}: ${response.status} ${text.slice(0, 300)}`);
  }
  const rows = parseCsv(text);
  if (!rows.length) throw new Error(`Sheet tab ${tabName} is empty`);
  return rows;
}

async function selectCell(page, cell) {
  const nameBox = page.locator('#t-name-box');
  await nameBox.fill(cell);
  await nameBox.press('Enter');
  await page.waitForFunction((expected) => document.querySelector('#t-name-box')?.value?.toUpperCase() === expected, cell);
}

async function readSelectedValue(page) {
  return (await page.locator('#t-formula-bar-input').innerText()).trim();
}

export async function writeAndVerifyUpdates(page, config, tabName, updates, onProgress = () => {}) {
  const url = `https://docs.google.com/spreadsheets/d/${config.spreadsheetId}/edit`;
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.locator('#t-name-box').waitFor({ state: 'visible', timeout: 30_000 });

  const tab = page.getByRole('button', { name: tabName, exact: true });
  await tab.waitFor({ state: 'visible', timeout: 15_000 });
  await tab.click();
  await page.waitForFunction((expected) => document.querySelector('.docs-sheet-active-tab')?.innerText.trim() === expected, tabName);

  const editable = await page.locator('#t-formula-bar-input .cell-input').getAttribute('contenteditable');
  if (editable !== 'true') throw new Error('Google Sheets is read-only. Sign in with an editor account or grant link editing.');

  const pendingUpdates = updates.filter((update) => update.changed);
  for (const update of pendingUpdates) {
    // Detect moved/replaced accounts and manual changes before touching AE.
    await selectCell(page, `U${update.row}`);
    if (await readSelectedValue(page) !== update.sheetLabel) throw new Error(`Account changed at U${update.row}; refresh before syncing.`);
    await selectCell(page, update.cell);
    const before = await readSelectedValue(page);
    const oldNumber = Number(String(update.previousValue).replace(/,/g, ''));
    const beforeNumber = Number(before.replace(/,/g, ''));
    if ((before === '') !== (String(update.previousValue).trim() === '') || !Number.isFinite(beforeNumber) || !Number.isFinite(oldNumber) || Math.abs(beforeNumber - oldNumber) > 0.001) {
      throw new Error(`Withdrawal changed at ${update.cell}; refresh before syncing.`);
    }
    const formulaInput = page.locator('#t-formula-bar-input .cell-input');
    await formulaInput.click();
    await formulaInput.press('Control+A');
    await formulaInput.pressSequentially(update.amount.toFixed(2));
    await formulaInput.press('Enter');
    await selectCell(page, update.cell);
    const immediateValue = await readSelectedValue(page);
    const immediateNumber = Number(immediateValue.replace(/,/g, ''));
    if (!immediateValue || !Number.isFinite(immediateNumber) || Math.abs(immediateNumber - update.amount) > 0.001) {
      throw new Error(`Sheet did not save ${update.cell}: expected ${update.amount}, got "${immediateValue}". Check Google edit permission.`);
    }
    onProgress({ phase: 'written', cell: update.cell, amount: update.amount });
  }

  if (pendingUpdates.length) {
    await page.waitForTimeout(1_500);
    await page.waitForFunction(() => /บันทึกไปยังไดรฟ์แล้ว|Saved to Drive/.test(document.body.innerText), null, { timeout: 30_000 });
  }

  const verified = [];
  for (const update of updates) {
    await selectCell(page, update.cell);
    const displayed = await readSelectedValue(page);
    const actual = Number(displayed.replace(/,/g, ''));
    if (!displayed || !Number.isFinite(actual) || Math.abs(actual - update.amount) > 0.001) {
      throw new Error(`Verification failed at ${update.cell}: expected ${update.amount}, got "${displayed}"`);
    }
    verified.push({ ...update, verifiedValue: displayed });
    onProgress({ phase: 'verified', cell: update.cell, amount: update.amount });
  }
  return verified;
}
