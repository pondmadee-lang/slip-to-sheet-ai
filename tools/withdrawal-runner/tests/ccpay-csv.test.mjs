import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCcpayDailyCloseCsv, MAX_CCPAY_CSV_BYTES } from '../src/ccpay-csv.mjs';
import { createRunner } from '../src/runner.mjs';
import { writeAndVerifyCsvUpdates as writeAndVerifyUpdates } from '../src/ccpay-csv-sheet.mjs';

const day = '2026-11-23';
const header = 'บัญชี,เลขบัญชี,ธนาคาร,ประเภท,ยอดต้นวัน,ลูกค้าฝาก,ฝากผ่าน GW,แอดมินเติม,บอทโอน,บอทโอนเศษ,แอดมินถอน,ค่าธรรมเนียม,ค่าธรรมเนียมธนาคาร,ยอดปลายวัน,ยอดในระบบตอนนี้';
const account = 'ทดสอบ,012-345-6789,BBL,ถอน,100,0,0,0,"1,234.50",27,700,0,0,0,0';
const csv = (...accounts) => ['"สรุปวัน","2026-11-23"', 'ถอนสำเร็จ,9999,4 ใบ', '', 'ยอดรายบัญชีของเรา', header, ...accounts, '', 'ถอนสำเร็จ จ่ายด้วยอะไร,ยอด,%', 'บอทโอน,9999,100'].join('\r\n');

test('dated export uses only account bot transfers and preserves leading zeros', () => {
  const report = parseCcpayDailyCloseCsv('\uFEFF' + csv(account, account.replace('012-', '112-').replace('"1,234.50"', '0')), day);
  assert.deepEqual(report, { day, accounts: [
    { accountName: 'ทดสอบ', accountNumber: '0123456789', botOut: { amount: 1234.5 } },
    { accountName: 'ทดสอบ', accountNumber: '1123456789', botOut: { amount: 0 } },
  ] });
});

test('rejects wrong date, duplicate accounts, swapped headers, malformed amounts and oversized files', () => {
  assert.throws(() => parseCcpayDailyCloseCsv(csv(account), '2026-11-22'), /day/);
  for (const text of [csv(), csv(account, account), csv(account).replace('บอทโอน,บอทโอนเศษ', 'บอทโอนเศษ,บอทโอน'),
    csv(account.replace(',ถอน,', ',ฝาก,')), ...['', '-12', '1e3', '1.234', '9999999999999999', '=42'].map(amount => csv(account.replace('"1,234.50"', amount))),
    'ก'.repeat(MAX_CCPAY_CSV_BYTES)]) assert.throws(() => parseCcpayDailyCloseCsv(text, day));
});

test('authenticated CSV reaches only a withdrawal job with 28 accounts and returns no deposit result', async (t) => {
  const calls = [];
  const secret = 'test-only-secret-with-at-least-32-characters';
  const result = { matchedAccounts: 28, changedAccounts: 1, totalAmount: 1234.5, otherSheetAccountsNotInCcpay: 93, tabName: '23/11/69' };
  const server = createRunner({ secret, now: () => new Date(day), run: args => { calls.push(args); return { ...result, updates: ['private'] }; } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const post = (payload, auth = true) => fetch(`http://127.0.0.1:${server.address().port}/jobs`, {
    method: 'POST', body: JSON.stringify(payload), headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${secret}` } : {}) },
  });
  const source = Array.from({ length: 28 }, (_, i) => account.replace('012-345-6789', String(1_000_000_000 + i)).replace('"1,234.50"', i === 0 ? '1234.50' : '0'));
  const input = { day, kind: 'withdraw', csv: csv(...source) };
  assert.equal((await post(input, false)).status, 401);
  assert.equal((await post({ ...input, kind: 'both' })).status, 400);
  assert.equal((await post({ day, csv: input.csv })).status, 400);
  assert.equal((await post({ ...input, csv: csv(...source.slice(1)) })).status, 422);
  assert.equal((await post({ ...input, csv: csv(...source, account) })).status, 422);
  assert.equal((await post({ ...input, day: '2026-11-22' })).status, 422);
  assert.equal(calls.length, 0);
  const response = await post(input);
  assert.equal(response.status, 202);
  const started = await response.json();
  assert.deepEqual(Object.keys(started).sort(), ['day', 'id', 'kind', 'status']);
  assert.deepEqual(calls, [{ day, kind: 'withdraw', csvReport: parseCcpayDailyCloseCsv(input.csv, day) }]);
  const final = await fetch(`http://127.0.0.1:${server.address().port}/jobs/${started.id}`, { headers: { Authorization: `Bearer ${secret}` } });
  assert.deepEqual(await final.json(), { ...started, status: 'success', result });
});

test('sheet writer rejects any target outside AE before opening Google Sheets', async () => {
  const config = { accountColumn: 'U', targetColumn: 'AE' };
  await assert.rejects(writeAndVerifyUpdates(null, config, '23/11/69', [{ row: 2, cell: 'AD2', amount: -10 }]), /only unique AE/);
  await assert.rejects(writeAndVerifyUpdates(null, { ...config, targetColumn: 'AD' }, '23/11/69', []), /only unique AE/);
});

test('writer preflights all targets before editing and only saves changed AE cells', async () => {
  const config = { spreadsheetId: 'test', accountColumn: 'U', targetColumn: 'AE' };
  const updates = [
    { row: 2, cell: 'AE2', sheetLabel: 'first', previousValue: '', amount: -20, changed: true },
    { row: 3, cell: 'AE3', sheetLabel: 'second', previousValue: '', amount: 0, changed: true },
    { row: 4, cell: 'AE4', sheetLabel: 'third', previousValue: '-30', amount: -30, changed: false },
  ];
  const cells = { U2: 'first', U3: 'second', U4: 'third', AE2: '', AE3: '-9', AE4: '-30', AD2: '123' };
  const writes = [];
  let selected, edit;
  const tab = { waitFor: async () => {}, click: async () => {} };
  const name = { waitFor: async () => {}, fill: async cell => { selected = cell; }, press: async () => {} };
  const formula = {
    getAttribute: async () => 'true', click: async () => {}, pressSequentially: async value => { edit = value; },
    press: async key => { if (key === 'Enter') { cells[selected] = edit; writes.push(selected); } },
  };
  const page = {
    goto: async () => {}, getByRole: () => tab, waitForTimeout: async () => {},
    locator: selector => selector === '#t-name-box' ? name : formula,
    waitForFunction: async (_fn, arg) => {
      if (typeof arg !== 'object' || !arg) return;
      assert.equal(arg.cell, selected);
      const text = cells[selected];
      if (!(arg.numeric ? text && Number(text) === arg.expected : text === arg.expected)) throw new Error('Timeout');
      return { jsonValue: async () => ({ text }), dispose: async () => {} };
    },
  };
  await assert.rejects(writeAndVerifyUpdates(page, config, '23/11/69', updates), /Unexpected value at AE3/);
  assert.deepEqual(writes, []);
  cells.AE3 = '';
  const verified = await writeAndVerifyUpdates(page, config, '23/11/69', updates);
  assert.deepEqual(writes, ['AE2', 'AE3']);
  assert.deepEqual(verified.map(update => Number(update.verifiedValue)), [-20, 0, -30]);
  assert.equal(cells.AD2, '123');
});