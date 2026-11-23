import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, normalizeAccountNumber, parseCsv, previousBangkokDay, sheetTabName } from '../src/lib.mjs';

const config = {
  accountColumn: 'U', targetColumn: 'AE', expectedAccountHeader: 'ชื่อบัญชี', expectedTargetHeader: 'รายการถอน',
};
const headers = Array.from({ length: 31 }, () => '');
headers[20] = 'ชื่อบัญชี';
headers[30] = 'รายการถอน';

test('CSV parser handles commas, quotes, CRLF and newlines', () => {
  assert.deepEqual(parseCsv('"a,b","say ""hi"""\r\n"line 1\nline 2",2\r\n'), [['a,b', 'say "hi"'], ['line 1\nline 2', '2']]);
});

test('previous Bangkok day is used just after midnight', () => {
  assert.equal(previousBangkokDay(new Date('2026-11-23T17:01:00Z')), '2026-11-23');
  assert.equal(previousBangkokDay(new Date('2026-11-30T17:01:00Z')), '2026-11-30');
});

test('sheet tab uses Buddhist calendar year', () => {
  assert.equal(sheetTabName('2026-11-23'), '23/11/69');
  assert.equal(sheetTabName('2027-01-01'), '01/01/70');
});

test('account number normalization accepts displayed hyphens', () => {
  assert.equal(normalizeAccountNumber('อมเรศ BBL 424-0-81855-1'), '4240818551');
});

test('plan matches account number and name prefix and reads botOut only', () => {
  const row = Array.from({ length: 31 }, () => '');
  row[20] = 'อมเรศ BBL 4240818551';
  const plan = buildPlan([{ accountNumber: '4240818551', accountName: 'อมเรศ ฮวดเจียม', botOut: { amount: 28303 }, residualOut: { amount: 999 } }], [headers, row], config);
  assert.equal(plan.updates[0].cell, 'AE2');
  assert.equal(plan.updates[0].amount, -28303);
  assert.equal(plan.updates[0].sourceAmount, 28303);
  assert.equal(plan.total, 28303);
});

test('plan rejects a name mismatch even when account number matches', () => {
  const row = Array.from({ length: 31 }, () => '');
  row[20] = 'สมชาย BBL 4240818551';
  assert.throws(() => buildPlan([{ accountNumber: '4240818551', accountName: 'อมเรศ ฮวดเจียม', botOut: { amount: 1 } }], [headers, row], config), /Name mismatch/);
});

test('plan rejects a CCPay account missing from the sheet', () => {
  assert.throws(() => buildPlan([{ accountNumber: '4240818551', accountName: 'อมเรศ ฮวดเจียม', botOut: { amount: 1 } }], [headers], config), /missing from sheet/);
});

test('negative existing value is unchanged and zero does not become negative zero', () => {
  const first = Array.from({ length: 31 }, () => '');
  const second = Array.from({ length: 31 }, () => '');
  first[20] = 'อมเรศ BBL 4240818551';
  first[30] = '-28,303.00';
  second[20] = 'กันธา BBL 2530988365';
  const accounts = [
    { accountNumber: '4240818551', accountName: 'อมเรศ ฮวดเจียม', botOut: { amount: 28303 } },
    { accountNumber: '2530988365', accountName: 'นางกันธา แก้ววันตา', botOut: { amount: 0 } },
  ];
  const plan = buildPlan(accounts, [headers, first, second], config);
  assert.equal(plan.updates[0].changed, false);
  assert.equal(plan.updates[1].amount, 0);
  assert.equal(Object.is(plan.updates[1].amount, -0), false);
});

test('rejects duplicate source/sheet accounts and missing amounts', () => {
  const row = [...headers]; row[20] = 'อมเรศ BBL 4240818551'; row[30] = '';
  const account = { accountNumber: '4240818551', accountName: 'อมเรศ ฮวดเจียม', botOut: { amount: 1 } };
  assert.throws(() => buildPlan([account, account], [headers, row], config), /Duplicate/);
  assert.throws(() => buildPlan([account], [headers, row, row], config), /Duplicate/);
  for (const amount of [null, undefined, '', true, -1, Infinity]) {
    assert.throws(() => buildPlan([{ ...account, botOut: { amount } }], [headers, row], config), /amount/);
  }
});
