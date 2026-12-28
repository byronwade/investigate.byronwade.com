#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const { preset } = JSON.parse(readFileSync('.output/nitro.json', 'utf8'));
if (preset === 'node-server') {
  await import('../.output/server/index.mjs');
} else if (preset === 'cloudflare-module') {
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('PORT must be between 1 and 65535');

  // Use this checkout's pinned Wrangler on every platform, without a shell or global install.
  const manifest = import.meta.resolve('wrangler/package.json');
  const { bin } = JSON.parse(readFileSync(new URL(manifest), 'utf8'));
  const cli = fileURLToPath(new URL(bin.wrangler, manifest));
  const worker = spawn(
    process.execPath,
    [
      cli,
      'dev',
      '--local',
      '--ip',
      '127.0.0.1',
      '--port',
      String(port),
      '--inspector-port',
      '0',
      '--show-interactive-dev-session=false',
    ],
    { stdio: 'inherit' },
  );
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => worker.kill(signal));
  }
  worker.once('exit', (code) => {
    process.exitCode = code ?? 1;
  });
} else {
  throw new Error(
    `Unknown Nitro preset "${preset}". Run pnpm build or pnpm build:node before starting.`,
  );
}
