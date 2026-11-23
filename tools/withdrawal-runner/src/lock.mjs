import { mkdir, open, unlink } from 'node:fs/promises';
import { dirname } from 'node:path';

// All entry points share this local, exclusive lock. Never expire a live writer's lock.
export async function acquireLock(path) {
  await mkdir(dirname(path), { recursive: true });
  let handle;
  try { handle = await open(path, 'wx', 0o600); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('SYNC_BUSY: Another sync is running or an interrupted run needs operator review.');
    throw error;
  }
  try { await handle.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })); }
  catch (error) { await handle.close(); await unlink(path); throw error; }
  let released = false;
  return async () => {
    if (released) return;
    released = true;
    await handle.close();
    await unlink(path);
  };
}