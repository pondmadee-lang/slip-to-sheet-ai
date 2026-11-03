// Exercise workerd, not Node/Vitest: receipt imports must resolve before going live.
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdir, writeFile, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const probe = createServer();
await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve));
const port = probe.address().port;
await new Promise((resolve) => probe.close(resolve));
await mkdir(new URL('../verification.local/', import.meta.url), { recursive: true });
const envFile = `verification.local/smoke-${randomUUID()}.env`;
await writeFile(new URL(`../${envFile}`, import.meta.url), '');
const args = ['wrangler', 'dev', '--local', '--port', String(port), '--var', 'TELEGRAM_WEBHOOK_SECRET:runtime-check', '--env-file', envFile, '--config', 'wrangler.jsonc'];
const child = process.platform === 'win32'
  ? spawn('cmd.exe', ['/d', '/s', '/c', `npx ${args.join(' ')}`], { cwd: root, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  : spawn('npx', args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
// Drain output without printing bindings, request headers or SDK details.
child.stdout.on('data', () => {});
child.stderr.on('data', () => {});
try {
  let ready = false;
  for (let i = 0; i < 90; i++) {
    try { ready = (await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(500) })).ok; } catch {}
    if (ready) break;
    if (child.exitCode !== null) throw new Error('Wrangler exited before startup');
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!ready) throw new Error('Worker startup timed out');
  // Includes a chat/message so the real ledger + Google Auth module graph loads.
  // No photo/text: no Sheets requests, OCR, bot replies or transaction writes.
  const response = await fetch(`http://127.0.0.1:${port}/api/public/telegram/webhook`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Telegram-Bot-Api-Secret-Token': 'runtime-check' },
    body: JSON.stringify({ update_id: -1, message: { message_id: -1, chat: { id: -1 } } }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok || !(await response.json()).ok) throw new Error(`Worker receipt import check failed (HTTP ${response.status})`);
  const balance = await fetch(`http://127.0.0.1:${port}/api/public/telegram/balance-webhook`, {
    method: 'POST', body: '{}', signal: AbortSignal.timeout(15_000),
  });
  if (balance.status !== 503 || await balance.text() !== 'Not configured')
    throw new Error('Worker balance route must load and fail closed without separate bot configuration');
  console.log('PASS: workerd loads receipt processing, ledger and Node dependencies without writes.');
  console.log('PASS: workerd loads balance reconciliation and rejects unconfigured requests without writes.');
} finally {
  if (process.platform === 'win32') spawnSync('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  else child.kill('SIGTERM');
  await unlink(new URL(`../${envFile}`, import.meta.url));
}
