import { createServer } from 'node:http';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bangkokDay, sheetTabName } from './lib.mjs';
import { DEPOSIT_PENDING_MESSAGE, DEPOSIT_VERIFIED_MESSAGE } from './deposits.mjs';
import { CCPAY_WITHDRAWAL_ACCOUNTS, MAX_CCPAY_CSV_BYTES, parseCcpayDailyCloseCsv } from './ccpay-csv.mjs';

const digest = (value) => createHash('sha256').update(value).digest();
const reply = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(JSON.stringify(body));
};
const count = (value) => {
  if (!Number.isSafeInteger(value) || value < 0) throw new Error('Invalid deposit count');
  return value;
};
const amount = (value) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > Number.MAX_SAFE_INTEGER) throw new Error('Invalid deposit amount');
  return value;
};

export function createRunner({ secret, run, now = () => new Date() }) {
  if (!secret || secret.length < 32) throw new Error('WITHDRAWAL_RUNNER_SECRET must be at least 32 characters.');
  const jobs = new Map();
  let active = false;
  return createServer({ requestTimeout: 15_000, headersTimeout: 10_000, maxHeaderSize: 8192 }, async (req, res) => {
    if (!timingSafeEqual(digest(req.headers.authorization ?? ''), digest(`Bearer ${secret}`))) {
      req.resume(); return reply(res, 401, { error: 'Unauthorized' });
    }
    try {
      if (req.method === 'GET' && /^\/jobs\/[0-9a-f-]{36}$/.test(req.url ?? '')) {
        const job = jobs.get(req.url.slice(6));
        return reply(res, job ? 200 : 404, job ?? { error: 'Job unavailable; check local logs before retrying.' });
      }
      if (req.method !== 'POST' || req.url !== '/jobs') { req.resume(); return reply(res, 404, { error: 'Not found' }); }
      if (!req.headers['content-type']?.startsWith('application/json')) { req.resume(); return reply(res, 415, { error: 'JSON required' }); }
      const chunks = [];
      let bytes = 0;
      for await (const chunk of req) {
        bytes += chunk.length;
        if (bytes > MAX_CCPAY_CSV_BYTES * 6 + 1024) return reply(res, 413, { error: 'Request too large' });
        chunks.push(chunk);
      }
      let day, kind, input, csvReport;
      try {
        input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes)));
        if (!input || typeof input !== 'object' || !Object.keys(input).every((key) => key === 'day' || key === 'kind' || key === 'csv') || typeof input.day !== 'string') throw new Error();
        day = input.day;
        kind = input.kind ?? 'withdraw';
        if (kind !== 'withdraw' && kind !== 'both') throw new Error();
        sheetTabName(day);
        if (day < '2000-01-01' || day > bangkokDay(now())) throw new Error();
      } catch { return reply(res, 400, { error: 'Invalid day or kind' }); }
      if (Object.hasOwn(input, 'csv')) {
        if (input.kind !== 'withdraw') return reply(res, 400, { error: 'CSV requires a withdrawal-only job' });
        try {
          csvReport = parseCcpayDailyCloseCsv(input.csv, day);
          if (csvReport.accounts.length !== CCPAY_WITHDRAWAL_ACCOUNTS) throw new Error('Unexpected number of CCPay withdrawal accounts');
        }
        catch { return reply(res, 422, { error: 'Invalid CCPay CSV' }); }
      } else if (bytes > 1024) { return reply(res, 413, { error: 'Request too large' }); }
      if (active) return reply(res, 409, { error: 'Sync already running; wait for completion.' });
      // Keep a bounded recent history; jobs contain counts, never account/session data.
      while (jobs.size >= 100) jobs.delete(jobs.keys().next().value);
      const job = { id: randomUUID(), day, kind, status: 'running' };
      jobs.set(job.id, job);
      active = true;
      reply(res, 202, job);
      Promise.resolve().then(() => run(csvReport ? { day, kind, csvReport } : { day, kind })).then((report) => {
        if (kind === 'both') {
          if (!report.deposit || !['pending', 'verified', 'success'].includes(report.deposit.status)) throw new Error('Invalid deposit result');
          const withdrawal = Object.fromEntries(['matchedAccounts', 'changedAccounts', 'totalAmount', 'otherSheetAccountsNotInCcpay', 'tabName'].map((key) => [key, report.withdrawal[key]]));
          let deposit;
          if (report.deposit.status === 'pending') {
            deposit = { status: 'pending', message: DEPOSIT_PENDING_MESSAGE };
          } else if (report.deposit.status === 'verified') {
            deposit = {
              status: 'verified', message: DEPOSIT_VERIFIED_MESSAGE,
              matchedAccounts: count(report.deposit.matchedAccounts),
              changedAccounts: count(report.deposit.changedAccounts),
              totalAmount: amount(report.deposit.totalAmount),
              matchedAmount: amount(report.deposit.matchedAmount),
              normalTransactionCount: count(report.deposit.normalTransactionCount),
              unmatchedSourceAccounts: count(report.deposit.unmatchedSourceAccounts),
              otherSheetAccountsWithoutDeposits: count(report.deposit.otherSheetAccountsWithoutDeposits),
              nameMismatchAccounts: count(report.deposit.nameMismatchAccounts),
              unmappedBankDirectoryAccounts: count(report.deposit.unmappedBankDirectoryAccounts),
              floatingCount: count(report.deposit.floatingCount),
              floatingAmount: amount(report.deposit.floatingAmount),
              anomalousRows: count(report.deposit.anomalousRows),
              excludedBonusRows: count(report.deposit.excludedBonusRows),
              excludedOutsideDayRows: count(report.deposit.excludedOutsideDayRows),
            };
            if (deposit.changedAccounts > deposit.matchedAccounts || deposit.nameMismatchAccounts > deposit.matchedAccounts || deposit.matchedAmount > deposit.totalAmount + 0.001) {
              throw new Error('Invalid verified deposit summary');
            }
          } else {
            deposit = { status: 'success' };
          }
          job.result = {
            kind: 'both', tabName: report.tabName, withdrawal,
            deposit,
          };
          job.status = report.deposit.status === 'success' ? 'success' : 'partial';
        } else {
          job.result = Object.fromEntries(['matchedAccounts', 'changedAccounts', 'totalAmount', 'otherSheetAccountsNotInCcpay', 'tabName'].map((key) => [key, report[key]]));
          job.status = 'success';
        }
      }).catch(() => {
        job.status = 'error';
        job.error = 'ซิงค์ไม่สำเร็จ อาจมีการเขียนบางส่วนแล้ว โปรดตรวจ .logs/latest.json และ .auth/sync.lock ในเครื่องก่อนลองใหม่';
      }).finally(() => { active = false; });
    } catch { if (!res.headersSent) reply(res, 500, { error: 'Runner request failed' }); }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { runSync } = await import('./sync.mjs');
  const port = Number(process.env.WITHDRAWAL_RUNNER_PORT || 4319);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid runner port');
  createRunner({ secret: process.env.WITHDRAWAL_RUNNER_SECRET, run: runSync }).listen(port, '127.0.0.1', () => {
    console.log(`Withdrawal runner listening on 127.0.0.1:${port}; authenticated HTTPS tunnel required for website access.`);
  });
}