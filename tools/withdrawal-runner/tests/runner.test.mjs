import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRunner } from '../src/runner.mjs';
import { acquireLock } from '../src/lock.mjs';
import { sheetTabName } from '../src/lib.mjs';
import { DEPOSIT_PENDING_MESSAGE, DEPOSIT_VERIFIED_MESSAGE } from '../src/deposits.mjs';

const secret = 'test-only-secret-with-at-least-32-characters';
async function fixture(t, run) {
  const server = createRunner({ secret, run, now: () => new Date('2026-11-23T12:00:00Z') });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, body, auth = true) => fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: `Bearer ${secret}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

test('lock excludes manual/scheduled writers and releases explicitly', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'withdraw-lock-'));
  try {
    const path = join(dir, 'sync.lock');
    const release = await acquireLock(path);
    await assert.rejects(acquireLock(path), /SYNC_BUSY/);
    await release(); await release();
    await (await acquireLock(path))();
  } finally { await rm(dir, { recursive: true }); }
});
test('rejects invalid real dates and short secrets', () => {
  assert.throws(() => sheetTabName('2026-02-30'), /Invalid day/);
  assert.throws(() => createRunner({ secret: 'short' }), /32/);
});
test('unauthenticated start/status and invalid inputs never execute', async (t) => {
  let runs = 0;
  const request = await fixture(t, () => { runs++; });
  assert.equal((await request('/jobs', { day: '2026-11-22' }, false)).status, 401);
  assert.equal((await request('/jobs/00000000-0000-4000-8000-000000000000', undefined, false)).status, 401);
  for (const day of ['2026-02-30', '2026-11-24', '../secret', null]) {
    assert.equal((await request('/jobs', { day })).status, 400);
  }
  assert.equal((await request('/jobs', { day: '2026-11-22', command: 'anything' })).status, 400);
  assert.equal((await request('/jobs', { day: '2026-11-22', kind: 'deposit' })).status, 400);
  assert.equal(runs, 0);
});
test('legacy day-only job keeps withdraw kind, bounded response and old success result', async (t) => {
  let finish;
  let input;
  const request = await fixture(t, (args) => { input = args; return new Promise((resolve) => { finish = resolve; }); });
  const started = await request('/jobs', { day: '2026-11-22' });
  assert.equal(started.status, 202);
  const job = await started.json();
  assert.deepEqual({ day: job.day, kind: job.kind, status: job.status }, { day: '2026-11-22', kind: 'withdraw', status: 'running' });
  assert.deepEqual(input, { day: '2026-11-22', kind: 'withdraw' });
  assert.deepEqual(await (await request(`/jobs/${job.id}`)).json(), job);
  assert.equal((await request('/jobs', { day: '2026-11-22' })).status, 409);
  finish({ matchedAccounts: 28, changedAccounts: 0, totalAmount: 561578, otherSheetAccountsNotInCcpay: 2, tabName: '22/11/69', updates: ['PRIVATE'] });
  const result = await (await request(`/jobs/${job.id}`)).json();
  assert.equal(result.status, 'success');
  assert.equal(result.kind, 'withdraw');
  assert.equal(result.result.kind, undefined);
  assert.equal(result.result.totalAmount, 561578);
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
});
test('both job returns running identity then a safe partial withdrawal result with pending deposit', async (t) => {
  let finish;
  let input;
  const request = await fixture(t, (args) => { input = args; return new Promise((resolve) => { finish = resolve; }); });
  const job = await (await request('/jobs', { day: '2026-11-22', kind: 'both' })).json();
  assert.deepEqual({ day: job.day, kind: job.kind, status: job.status }, { day: '2026-11-22', kind: 'both', status: 'running' });
  assert.deepEqual(input, { day: '2026-11-22', kind: 'both' });
  assert.deepEqual(await (await request(`/jobs/${job.id}`)).json(), job);
  const withdrawal = { matchedAccounts: 28, changedAccounts: 3, totalAmount: 561578, otherSheetAccountsNotInCcpay: 2, tabName: '22/11/69', updates: ['PRIVATE'] };
  finish({ kind: 'both', tabName: '22/11/69', withdrawal, deposit: { status: 'pending', message: 'PRIVATE' } });
  const result = await (await request(`/jobs/${job.id}`)).json();
  assert.equal(result.status, 'partial');
  assert.deepEqual(result.result, {
    kind: 'both', tabName: '22/11/69',
    withdrawal: { matchedAccounts: 28, changedAccounts: 3, totalAmount: 561578, otherSheetAccountsNotInCcpay: 2, tabName: '22/11/69' },
    deposit: { status: 'pending', message: DEPOSIT_PENDING_MESSAGE },
  });
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
});
test('both job can represent a future successful deposit without changing the result shape', async (t) => {
  const withdrawal = { matchedAccounts: 1, changedAccounts: 1, totalAmount: 100, otherSheetAccountsNotInCcpay: 0, tabName: '22/11/69' };
  const request = await fixture(t, async () => ({ kind: 'both', tabName: '22/11/69', withdrawal, deposit: { status: 'success' } }));
  const job = await (await request('/jobs', { day: '2026-11-22', kind: 'both' })).json();
  const result = await (await request(`/jobs/${job.id}`)).json();
  assert.equal(result.status, 'success');
  assert.deepEqual(result.result, { kind: 'both', tabName: '22/11/69', withdrawal, deposit: { status: 'success' } });
});
test('both job returns only safe verified deposit totals and remains partial while AD is not written', async (t) => {
  const withdrawal = { matchedAccounts: 1, changedAccounts: 1, totalAmount: 100, otherSheetAccountsNotInCcpay: 0, tabName: '22/11/69' };
  const deposit = {
    status: 'verified', message: 'PRIVATE', matchedAccounts: 2, changedAccounts: 1,
    totalAmount: 1234.5, matchedAmount: 1200, normalTransactionCount: 7,
    unmatchedSourceAccounts: 1, otherSheetAccountsWithoutDeposits: 3,
    nameMismatchAccounts: 1, unmappedBankDirectoryAccounts: 0, floatingCount: 2,
    floatingAmount: 34.5, anomalousRows: 0, excludedBonusRows: 4,
    excludedOutsideDayRows: 2, updates: ['PRIVATE ACCOUNT'],
  };
  const request = await fixture(t, async () => ({ kind: 'both', tabName: '22/11/69', withdrawal, deposit }));
  const job = await (await request('/jobs', { day: '2026-11-22', kind: 'both' })).json();
  const result = await (await request(`/jobs/${job.id}`)).json();
  assert.equal(result.status, 'partial');
  const { updates: _updates, ...safeDeposit } = deposit;
  assert.deepEqual(result.result.deposit, { ...safeDeposit, message: DEPOSIT_VERIFIED_MESSAGE });
  assert.equal('updates' in result.result.deposit, false);
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
});
test('verified deposit summary rejects inconsistent counts and amounts', async (t) => {
  const withdrawal = { matchedAccounts: 1, changedAccounts: 0, totalAmount: 100, otherSheetAccountsNotInCcpay: 0, tabName: '22/11/69' };
  const base = {
    status: 'verified', matchedAccounts: 2, changedAccounts: 1, totalAmount: 100,
    matchedAmount: 100, normalTransactionCount: 2, unmatchedSourceAccounts: 0,
    otherSheetAccountsWithoutDeposits: 0, nameMismatchAccounts: 0,
    unmappedBankDirectoryAccounts: 0, floatingCount: 0, floatingAmount: 0,
    anomalousRows: 0, excludedBonusRows: 0, excludedOutsideDayRows: 0,
  };
  for (const deposit of [{ ...base, nameMismatchAccounts: 3 }, { ...base, matchedAmount: 100.01 }]) {
    const request = await fixture(t, async () => ({ kind: 'both', tabName: '22/11/69', withdrawal, deposit }));
    const job = await (await request('/jobs', { day: '2026-11-22', kind: 'both' })).json();
    const result = await (await request(`/jobs/${job.id}`)).json();
    assert.equal(result.status, 'error');
  }
});
test('failure is safe and does not leak source errors', async (t) => {
  const request = await fixture(t, async () => { throw new Error('PRIVATE SESSION'); });
  const job = await (await request('/jobs', { day: '2026-11-22' })).json();
  const result = await (await request(`/jobs/${job.id}`)).json();
  assert.equal(result.status, 'error');
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  assert.equal((await request('/jobs/00000000-0000-4000-8000-000000000000')).status, 404);
});