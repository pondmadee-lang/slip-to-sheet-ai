import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRunner } from '../src/runner.mjs';
import { acquireLock } from '../src/lock.mjs';
import { sheetTabName } from '../src/lib.mjs';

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
  assert.equal(runs, 0);
});
test('single running job, bounded response, poll result without private fields', async (t) => {
  let finish;
  const request = await fixture(t, () => new Promise((resolve) => { finish = resolve; }));
  const started = await request('/jobs', { day: '2026-11-22' });
  assert.equal(started.status, 202);
  const job = await started.json();
  assert.equal(job.status, 'running');
  assert.equal((await request('/jobs', { day: '2026-11-22' })).status, 409);
  finish({ matchedAccounts: 28, changedAccounts: 0, totalAmount: 561578, otherSheetAccountsNotInCcpay: 2, tabName: '22/11/69', updates: ['PRIVATE'] });
  const result = await (await request(`/jobs/${job.id}`)).json();
  assert.equal(result.status, 'success');
  assert.equal(result.result.totalAmount, 561578);
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
});
test('failure is safe and does not leak source errors', async (t) => {
  const request = await fixture(t, async () => { throw new Error('PRIVATE SESSION'); });
  const job = await (await request('/jobs', { day: '2026-11-22' })).json();
  const result = await (await request(`/jobs/${job.id}`)).json();
  assert.equal(result.status, 'error');
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  assert.equal((await request('/jobs/00000000-0000-4000-8000-000000000000')).status, 404);
});