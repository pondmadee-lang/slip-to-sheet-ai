// Offline contract checks for the actual direct Gemini OCR module; no network or sheet writes.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
execFileSync(process.execPath, [fileURLToPath(new URL('../node_modules/vitest/vitest.mjs', import.meta.url)), 'run', 'src/lib/ai.server.test.ts', '--reporter=dot'], { stdio: 'inherit' });
