#!/usr/bin/env node
import { spawnSync } from 'node:child_process';

const steps = [
  ['pnpm', ['format:check']],
  ['pnpm', ['check']],
  ['pnpm', ['typecheck']],
  ['pnpm', ['test:coverage']],
  ['pnpm', ['knip']],
  // Exclude generated route tree: it participates in TanStack Router's intentional graph.
  [
    'pnpm',
    [
      'exec',
      'madge',
      '--circular',
      '--extensions',
      'ts,tsx',
      '--exclude',
      'routeTree\\.gen\\.ts',
      'src',
    ],
  ],
  ['pnpm', ['build']],
  ['pnpm', ['bundle:report']],
  ['pnpm', ['perf']],
  // Exercise the same artifact that just passed the size checks. Start the Worker once.
  ['pnpm', ['exec', 'playwright', 'test', '--project=smoke', '--project=a11y', '--workers=2']],
];

function run(command, args) {
  console.info(`\n==> ${command} ${args.join(' ')}`);
  const result = spawnSync(command, args, {
    stdio: 'inherit',
    env: { ...process.env, E2E_PREBUILT: '1' },
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) {
    console.error(`\nVerification failed: ${command} ${args.join(' ')}`);
    process.exit(result.status ?? 1);
  }
}

console.info('Running full local verification pipeline');
for (const [command, args] of steps) {
  run(command, args);
}
console.info('\nAll verification steps passed.');
