#!/usr/bin/env node
/**
 * Starts Vitest from the repository root with an upper-case Windows drive letter.
 *
 * Why: on Windows, if Vitest is launched from a working directory spelled `d:\jaderoom` (as some
 * editors and shells report it), the test workers load Vitest from `d:\...` while test files
 * import `vitest` resolved by Vite as `D:/...`. Node's ESM cache keys modules by URL, so the test
 * file gets a second Vitest instance without a runner and every file in the `packages` and
 * `server` projects fails with "Vitest failed to find the current suite" (0 tests run).
 * Reproduced deterministically in Phase 03A.1; see docs/testing.md → "Vitest drive-letter issue".
 *
 * Usage: node scripts/vitest.mjs [vitest args...]   (npm test / npm run test:watch use this)
 * All arguments and the exit code pass through unchanged. Nothing is retried.
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const upperDrive = (p) => p.replace(/^([a-z]):/, (_, d) => `${d.toUpperCase()}:`);
const root = upperDrive(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
const bin = path.join(root, 'node_modules', 'vitest', 'vitest.mjs');

const child = spawn(process.execPath, [bin, ...process.argv.slice(2)], { cwd: root, stdio: 'inherit' });
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 1);
});
