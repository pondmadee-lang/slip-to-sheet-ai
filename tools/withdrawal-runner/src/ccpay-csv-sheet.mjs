async function selectValue(page, tabName, cell, expected, numeric = false) {
  const nameBox = page.locator('#t-name-box');
  await nameBox.fill(cell);
  await nameBox.press('Enter');
  try {
    const value = await page.waitForFunction(({ tabName, cell, expected, numeric }) => {
      if (document.querySelector('.docs-sheet-active-tab')?.innerText.trim() !== tabName || document.querySelector('#t-name-box')?.value?.toUpperCase() !== cell) return false;
      const text = document.querySelector('#t-formula-bar-input .cell-input')?.innerText.trim();
      if (text === undefined) return false;
      const number = Number(text.replace(/,/g, ''));
      const matches = numeric ? Boolean(text) && Number.isFinite(number) && Math.abs(number - expected) < 0.001 : text === expected;
      return matches ? { text } : false;
    }, { tabName, cell, expected, numeric }, { timeout: 7_500 });
    try { return (await value.jsonValue()).text; }
    finally { await value.dispose(); }
  } catch { throw new Error(`Unexpected value at ${cell}; check the sheet before retrying.`); }
}

export async function writeAndVerifyCsvUpdates(page, config, tabName, updates, onProgress = () => {}) {
  if (config.accountColumn !== 'U' || config.targetColumn !== 'AE' || updates.some(update =>
    !Number.isSafeInteger(update.row) || update.row < 2 || update.cell !== `AE${update.row}` || !Number.isFinite(update.amount) || update.amount > 0
  ) || new Set(updates.map(update => update.cell)).size !== updates.length) throw new Error('Invalid withdrawal write plan; only unique AE cells can be written.');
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
  const checkBefore = async (update) => {
    await selectValue(page, tabName, `U${update.row}`, update.sheetLabel);
    const previous = String(update.previousValue).trim();
    const number = Number(previous.replace(/,/g, ''));
    if (previous && !Number.isFinite(number)) throw new Error(`Withdrawal at ${update.cell} is not a number.`);
    await selectValue(page, tabName, update.cell, previous ? number : '', Boolean(previous));
  };
  // Preflight every target before the first write, then recheck immediately before each edit.
  for (const update of pendingUpdates) await checkBefore(update);
  for (const update of pendingUpdates) {
    await checkBefore(update);
    const formulaInput = page.locator('#t-formula-bar-input .cell-input');
    await formulaInput.click();
    await formulaInput.press('Control+A');
    await formulaInput.pressSequentially(update.amount.toFixed(2));
    await formulaInput.press('Enter');
    await selectValue(page, tabName, update.cell, update.amount, true);
    onProgress({ phase: 'written', cell: update.cell, amount: update.amount });
  }

  if (pendingUpdates.length) {
    await page.waitForTimeout(1_500);
    await page.waitForFunction(() => /บันทึกไปยังไดรฟ์แล้ว|Saved to Drive/.test(document.body.innerText), null, { timeout: 30_000 });
  }

  const verified = [];
  for (const update of updates) {
    await selectValue(page, tabName, `U${update.row}`, update.sheetLabel);
    const displayed = await selectValue(page, tabName, update.cell, update.amount, true);
    verified.push({ ...update, verifiedValue: displayed });
    onProgress({ phase: 'verified', cell: update.cell, amount: update.amount });
  }
  return verified;
}
