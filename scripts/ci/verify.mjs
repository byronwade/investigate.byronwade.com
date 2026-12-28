#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { verify } from './verification-plan.mjs';

function secondsSince(start) {
  return ((performance.now() - start) / 1000).toFixed(1);
}

async function run(...args) {
  const command = `pnpm ${args.join(' ')}`;
  console.info(`\n==> ${command}`);
  const start = performance.now();
  const child = spawn('pnpm', args, {
    stdio: 'inherit',
    env: { ...process.env, E2E_PREBUILT: '1' },
    shell: process.platform === 'win32',
  });
  const [code, signal] = await once(child, 'close');
  if (code !== 0) {
    throw new Error(
      `Verification failed after ${secondsSince(start)}s: ${command} (${signal ?? code})`,
    );
  }
  console.info(`Passed in ${secondsSince(start)}s: ${command}`);
}

const start = performance.now();
await verify(process.argv.slice(2), run, { parallel: process.env.GITHUB_ACTIONS === 'true' });
console.info(`\nAll verification steps passed in ${secondsSince(start)}s.`);
