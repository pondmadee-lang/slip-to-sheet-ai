import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { columnIndex, namesMatch, normalizeAccountNumber, sheetAccountName } from './lib.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export const DEPOSIT_PENDING_MESSAGE = 'ยังตรวจสอบยอดฝากจาก WingClub ไม่สำเร็จ จึงไม่เขียนคอลัมน์ AD กรุณาตรวจ session และ log ในเครื่อง';
export const DEPOSIT_VERIFIED_MESSAGE = 'ดึงและตรวจสอบยอดฝากจาก WingClub แล้ว แต่ยังไม่เขียนคอลัมน์ AD จนกว่าจะยืนยันผล dry-run';

function nextDay(day) {
  const value = new Date(`${day}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

function amountOf(value, label) {
  const amount = Number(String(value ?? '').replace(/,/g, '').trim());
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) throw new Error(`Invalid WingClub amount for ${label}`);
  return amount;
}

const addMoney = (left, right) => Math.round((left + right) * 100) / 100;

/** Apply the legacy deposit boundaries to WingClub JSON. */
export function summarizeWingclubDeposits(creditRows, bankRows, day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Array.isArray(creditRows) || !Array.isArray(bankRows)) {
    throw new Error('Invalid WingClub deposit input');
  }

  const bankDirectory = new Map();
  for (const bank of bankRows) {
    const accountNumber = normalizeAccountNumber(bank?.bankaccount);
    if (!accountNumber) continue;
    if (bankDirectory.has(accountNumber)) throw new Error(`Duplicate WingClub bank account ${accountNumber}`);
    bankDirectory.set(accountNumber, {
      accountName: String(bank?.realname ?? '').trim(),
      bankCode: String(bank?.bankname ?? '').trim().toUpperCase(),
    });
  }

  const accounts = new Map();
  const seenIds = new Set();
  let exactDayRows = 0;
  let excludedStatusRows = 0;
  let excludedOutsideDayRows = 0;
  let excludedBonusRows = 0;
  let normalTransactionCount = 0;
  let floatingCount = 0;
  let floatingAmount = 0;
  let anomalousRows = 0;
  let anomalousAmount = 0;

  for (const row of creditRows) {
    if (String(row?.statusID ?? '') !== '1') { excludedStatusRows++; continue; }
    if (String(row?.datetime ?? '').slice(0, 10) !== day) { excludedOutsideDayRows++; continue; }
    exactDayRows++;

    const id = String(row?.ID ?? '').trim();
    if (!id || seenIds.has(id)) throw new Error(`Duplicate/invalid WingClub credit ID for ${day}`);
    seenIds.add(id);

    if (row?.isBonus === true || /bonus|โบนัส/i.test(String(row?.description ?? ''))) {
      excludedBonusRows++;
      continue;
    }

    const amount = amountOf(row?.amount, id);
    const rawDestination = String(row?.toaccount ?? '').trim();
    const accountNumber = normalizeAccountNumber(rawDestination);
    if (accountNumber) {
      const directory = bankDirectory.get(accountNumber);
      const bankCode = String(row?.tobank ?? directory?.bankCode ?? '').trim().toUpperCase();
      const current = accounts.get(accountNumber) ?? {
        accountNumber,
        accountName: directory?.accountName ?? '',
        bankCode,
        amount: 0,
        count: 0,
        directoryMatched: Boolean(directory),
      };
      if (current.bankCode && bankCode && current.bankCode !== bankCode) throw new Error(`Conflicting WingClub bank code for ${accountNumber}`);
      current.amount = addMoney(current.amount, amount);
      current.count++;
      accounts.set(accountNumber, current);
      normalTransactionCount++;
      continue;
    }

    // Legacy SOS floating rule: no destination account and no transfer timestamp.
    const transferTime = String(row?.datetime_bank ?? '').trim();
    if (!rawDestination && transferTime && !/[1-9]/.test(transferTime)) {
      floatingAmount = addMoney(floatingAmount, amount);
      floatingCount++;
    } else {
      anomalousAmount = addMoney(anomalousAmount, amount);
      anomalousRows++;
    }
  }

  const accountTotals = [...accounts.values()].sort((a, b) => a.accountNumber.localeCompare(b.accountNumber));
  return {
    day,
    sourceRows: creditRows.length,
    exactDayRows,
    excludedStatusRows,
    excludedOutsideDayRows,
    excludedBonusRows,
    normalTransactionCount,
    accounts: accountTotals,
    totalAmount: accountTotals.reduce((sum, account) => addMoney(sum, account.amount), 0),
    floatingCount,
    floatingAmount,
    anomalousRows,
    anomalousAmount,
    unmappedBankDirectoryAccounts: accountTotals.filter((account) => !account.directoryMatched).length,
  };
}

/** Compare aggregated WingClub deposits with AD without writing any sheet cell. */
export function buildDepositPlan(source, rows, config) {
  const accountColumn = columnIndex(config.accountColumn);
  const targetColumn = columnIndex(config.depositTargetColumn);
  const headers = rows[0] ?? [];
  if (headers[accountColumn]?.trim() !== config.expectedAccountHeader) {
    throw new Error(`Unexpected ${config.accountColumn}1 header: ${headers[accountColumn] ?? '(empty)'}`);
  }
  if (headers[targetColumn]?.trim() !== config.expectedDepositHeader) {
    throw new Error(`Unexpected ${config.depositTargetColumn}1 header: ${headers[targetColumn] ?? '(empty)'}`);
  }

  const sheetByNumber = new Map();
  for (let index = 1; index < rows.length; index++) {
    const label = String(rows[index]?.[accountColumn] ?? '').trim();
    if (!label) continue;
    const accountNumber = normalizeAccountNumber(label);
    if (!accountNumber) continue;
    if (sheetByNumber.has(accountNumber)) throw new Error(`Duplicate sheet account ${accountNumber} at row ${index + 1}`);
    sheetByNumber.set(accountNumber, { row: index + 1, label, sheetName: sheetAccountName(label) });
  }

  const sourceNumbers = new Set();
  const updates = [];
  const missingInSheet = [];
  const nameMismatches = [];
  for (const account of source.accounts) {
    if (sourceNumbers.has(account.accountNumber)) throw new Error(`Duplicate WingClub source account ${account.accountNumber}`);
    sourceNumbers.add(account.accountNumber);
    const sheet = sheetByNumber.get(account.accountNumber);
    if (!sheet) {
      missingInSheet.push({ accountNumber: account.accountNumber, amount: account.amount, count: account.count });
      continue;
    }
    const previousValue = String(rows[sheet.row - 1]?.[targetColumn] ?? '');
    const previousNumber = Number(previousValue.replace(/,/g, ''));
    const nameMismatch = Boolean(account.accountName) && !namesMatch(sheet.sheetName, account.accountName);
    const update = {
      row: sheet.row,
      cell: `${config.depositTargetColumn}${sheet.row}`,
      accountNumber: account.accountNumber,
      sheetName: sheet.sheetName,
      sheetLabel: sheet.label,
      sourceName: account.accountName,
      bankCode: account.bankCode,
      transactionCount: account.count,
      amount: account.amount,
      previousValue,
      changed: previousValue.trim() === '' || !Number.isFinite(previousNumber) || Math.abs(previousNumber - account.amount) > 0.001,
      nameMismatch,
    };
    updates.push(update);
    if (nameMismatch) nameMismatches.push(update);
  }

  return {
    updates,
    missingInSheet,
    nameMismatches,
    matchedAccounts: updates.length,
    changedAccounts: updates.filter((update) => update.changed).length,
    matchedAmount: updates.reduce((sum, update) => addMoney(sum, update.amount), 0),
    otherSheetAccountsWithoutDeposits: [...sheetByNumber.keys()].filter((number) => !sourceNumbers.has(number)).length,
  };
}

export async function fetchWingclubDepositData(page, config, day) {
  const baseUrl = new URL(config.wingclubBaseUrl).origin;
  await page.goto(`${baseUrl}/amb/summary/credit`, { waitUntil: 'domcontentloaded' });
  const current = new URL(page.url());
  if (current.origin !== baseUrl || current.pathname === '/login' || current.pathname === '/login2fa' || !current.pathname.startsWith('/amb/')) {
    throw new Error('WingClub session expired. Run npm run login:wingclub.');
  }

  const result = await page.evaluate(async ({ baseUrl: origin, day: selectedDay, endDay }) => {
    const headers = { Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' };
    const params = new URLSearchParams({
      limit: '', ac: '', username: '', bank: '', description: '', status: '1',
      sd: `${selectedDay} 00:00`, ed: `${endDay} 00:00`, _: String(Date.now()),
    });
    const readJson = async (url) => {
      const response = await fetch(url, { headers, credentials: 'same-origin', cache: 'no-store' });
      const text = await response.text();
      let body;
      try { body = JSON.parse(text); } catch { body = null; }
      return { status: response.status, body };
    };
    const [credits, banks] = await Promise.all([
      readJson(`${origin}/ajax/amb_creditamb_json?${params}`),
      readJson(`${origin}/ajax/bank_json?type=depositactive`),
    ]);
    return {
      creditStatus: credits.status,
      bankStatus: banks.status,
      credits: Array.isArray(credits.body?.data) ? credits.body.data.map((row) => ({
        ID: row.ID,
        datetime: row.datetime,
        amount: row.amount,
        description: row.description,
        statusID: row.statusID,
        datetime_bank: row.datetime_bank,
        tobank: row.tobank,
        toaccount: row.toaccount,
        isBonus: Object.values(row).some((value) => /bonus|โบนัส/i.test(String(value ?? ''))),
      })) : null,
      banks: Array.isArray(banks.body?.data) ? banks.body.data.map((bank) => ({
        bankname: bank.bankname,
        bankaccount: bank.bankaccount,
        realname: bank.realname,
      })) : null,
    };
  }, { baseUrl, day, endDay: nextDay(day) });

  if (result.creditStatus === 401 || result.creditStatus === 403 || result.bankStatus === 401 || result.bankStatus === 403) {
    throw new Error('WingClub authentication/permission failed. Refresh the saved session.');
  }
  if (result.creditStatus !== 200 || result.bankStatus !== 200 || !result.credits || !result.banks) {
    throw new Error(`WingClub read failed (${result.creditStatus}/${result.bankStatus}).`);
  }
  return summarizeWingclubDeposits(result.credits, result.banks, day);
}

export async function runDepositSync({ browser, day, rows, config }) {
  const statePath = resolve(root, '.auth/wingclub-state.json');
  const state = JSON.parse(await readFile(statePath, 'utf8'));
  // Cloudflare clearance is bound to the browser's User-Agent. Playwright's
  // default headless UA differs from headed Chrome even when the binary matches.
  const userAgent = `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${browser.version()} Safari/537.36`;
  const context = await browser.newContext({
    storageState: state,
    timezoneId: config.timezone,
    locale: 'th-TH',
    userAgent,
    viewport: { width: 1440, height: 1000 },
  });
  try {
    const page = await context.newPage();
    const source = await fetchWingclubDepositData(page, config, day);
    const plan = buildDepositPlan(source, rows, config);
    // Never replace a clearance/session created by headed login with state from
    // headless verification. Refresh WingClub state only through login:wingclub.
    return {
      status: 'verified',
      message: DEPOSIT_VERIFIED_MESSAGE,
      matchedAccounts: plan.matchedAccounts,
      changedAccounts: plan.changedAccounts,
      totalAmount: source.totalAmount,
      matchedAmount: plan.matchedAmount,
      normalTransactionCount: source.normalTransactionCount,
      unmatchedSourceAccounts: plan.missingInSheet.length,
      otherSheetAccountsWithoutDeposits: plan.otherSheetAccountsWithoutDeposits,
      nameMismatchAccounts: plan.nameMismatches.length,
      unmappedBankDirectoryAccounts: source.unmappedBankDirectoryAccounts,
      floatingCount: source.floatingCount,
      floatingAmount: source.floatingAmount,
      anomalousRows: source.anomalousRows,
      excludedBonusRows: source.excludedBonusRows,
      excludedOutsideDayRows: source.excludedOutsideDayRows,
      updates: plan.updates,
      missingInSheet: plan.missingInSheet,
      nameMismatches: plan.nameMismatches,
    };
  } finally {
    await context.close();
  }
}
