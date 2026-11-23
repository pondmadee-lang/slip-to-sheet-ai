import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDepositPlan, fetchWingclubDepositData, summarizeWingclubDeposits } from '../src/deposits.mjs';

const banks = [
  { bankname: 'kbank', bankaccount: '2211233640', realname: 'สุกัญญา พันพึ่ง' },
  { bankname: 'bbl', bankaccount: '0988423331', realname: 'อัครพล กันธา' },
];
const row = (ID, overrides = {}) => ({
  ID, datetime: '2026-11-22 12:00:00', amount: '100.00', description: 'direct', statusID: '1',
  datetime_bank: '2026-11-22 11:59:00', tobank: 'kbank', toaccount: '2211233640', isBonus: false,
  ...overrides,
});

test('WingClub summary uses credited day, completed status and excludes all bonus rows', () => {
  const result = summarizeWingclubDeposits([
    row('1'), row('2', { amount: '50.25' }),
    row('3', { datetime: '2026-11-23 00:00:01', amount: '999' }),
    row('4', { statusID: '0', amount: '888' }),
    row('5', { description: 'bonus-com', amount: '777' }),
    row('6', { description: 'direct', isBonus: true, amount: '666' }),
  ], banks, '2026-11-22');
  assert.equal(result.sourceRows, 6);
  assert.equal(result.normalTransactionCount, 2);
  assert.equal(result.totalAmount, 150.25);
  assert.equal(result.accounts[0].accountNumber, '2211233640');
  assert.equal(result.accounts[0].count, 2);
  assert.equal(result.excludedOutsideDayRows, 1);
  assert.equal(result.excludedStatusRows, 1);
  assert.equal(result.excludedBonusRows, 2);
});

test('WingClub summary separates legacy SOS floating rows and anomalous missing destinations', () => {
  const result = summarizeWingclubDeposits([
    row('1', { toaccount: '', tobank: '', datetime_bank: '0000-00-00 00:00:00', amount: '100.01', description: 'SOS-add-credit' }),
    row('2', { toaccount: '', tobank: '', datetime_bank: '0000-00-00 00:00:00', amount: '50.02', description: 'SOS-add-credit' }),
    row('3', { toaccount: 'invalid', datetime_bank: '2026-11-22 11:00:00', amount: '25' }),
    row('4', { toaccount: '', tobank: '', datetime_bank: '', amount: '10' }),
  ], banks, '2026-11-22');
  assert.deepEqual({ count: result.floatingCount, amount: result.floatingAmount }, { count: 2, amount: 150.03 });
  assert.deepEqual({ rows: result.anomalousRows, amount: result.anomalousAmount }, { rows: 2, amount: 35 });
  assert.equal(result.totalAmount, 0);
});

test('WingClub summary rejects duplicate IDs, invalid amounts and duplicate directory accounts', () => {
  assert.throws(() => summarizeWingclubDeposits([row('1'), row('1')], banks, '2026-11-22'), /Duplicate/);
  for (const amount of ['', '0', '-1', 'not-money']) {
    assert.throws(() => summarizeWingclubDeposits([row('1', { amount })], banks, '2026-11-22'), /amount/);
  }
  assert.throws(() => summarizeWingclubDeposits([row('1')], [...banks, banks[0]], '2026-11-22'), /Duplicate WingClub bank/);
});

test('deposit plan compares positive totals to AD and reports unmatched/name mismatches without writing', () => {
  const headers = Array.from({ length: 31 }, () => '');
  headers[20] = 'ชื่อบัญชี'; headers[29] = 'รายการฝาก';
  const a = Array.from({ length: 31 }, () => '');
  a[20] = 'สุกัญญา KBANK 2211233640'; a[29] = '150.25';
  const b = Array.from({ length: 31 }, () => '');
  b[20] = 'ชื่อไม่ตรง BBL 0988423331'; b[29] = '';
  const source = summarizeWingclubDeposits([
    row('1', { amount: '150.25' }),
    row('2', { amount: '200', tobank: 'bbl', toaccount: '0988423331' }),
    row('3', { amount: '300', tobank: 'ktb', toaccount: '7870520187' }),
  ], banks, '2026-11-22');
  const plan = buildDepositPlan(source, [headers, a, b], {
    accountColumn: 'U', depositTargetColumn: 'AD', expectedAccountHeader: 'ชื่อบัญชี', expectedDepositHeader: 'รายการฝาก',
  });
  assert.equal(plan.matchedAccounts, 2);
  assert.equal(plan.changedAccounts, 1);
  assert.equal(plan.matchedAmount, 350.25);
  const sukunya = plan.updates.find((update) => update.accountNumber === '2211233640');
  const akrapol = plan.updates.find((update) => update.accountNumber === '0988423331');
  assert.equal(sukunya.cell, 'AD2');
  assert.equal(sukunya.changed, false);
  assert.equal(akrapol.nameMismatch, true);
  assert.deepEqual(plan.missingInSheet, [{ accountNumber: '7870520187', amount: 300, count: 1 }]);
});

test('WingClub fetch refuses an expired login session before calling private JSON endpoints', async () => {
  let evaluated = false;
  const page = {
    goto: async () => {},
    url: () => 'https://wingclub.center789.com/login',
    evaluate: async () => { evaluated = true; },
  };
  await assert.rejects(fetchWingclubDepositData(page, { wingclubBaseUrl: 'https://wingclub.center789.com' }, '2026-11-22'), /session expired/);
  assert.equal(evaluated, false);
});

test('deposit verification is structurally read-only and never replaces headed login state', () => {
  const source = readFileSync(new URL('../src/deposits.mjs', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /writeAndVerifyUpdates|pressSequentially|writeFile/);
  assert.doesNotMatch(source, /context\.storageState\s*\(/);
});