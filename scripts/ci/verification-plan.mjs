export async function verify(args, run, { parallel = false } = {}) {
  const [suite = 'pr'] = args;
  if (args.length > 1 || !['pr', 'main', 'all'].includes(suite)) {
    throw new Error('Usage: pnpm verify [pr|main|all]');
  }

  await run('format:check');
  await run('check');
  // Hosted Ubuntu has four cores. TypeScript writes its own build info, Vitest writes coverage.
  if (parallel) {
    const checks = await Promise.allSettled([run('typecheck'), run('test:coverage')]);
    for (const check of checks) {
      if (check.status === 'rejected') throw check.reason;
    }
  } else {
    await run('typecheck');
    await run('test:coverage');
  }
  await run(suite === 'all' ? 'knip:full' : 'knip');
  // The generated tree participates in TanStack Router's intentional graph.
  await run(
    'exec',
    'madge',
    '--circular',
    '--extensions',
    'ts,tsx',
    '--exclude',
    'routeTree\\.gen\\.ts',
    'src',
  );
  await run('build');
  await run('bundle:report');
  await run('perf');

  // One server per suite. An unfiltered run includes future Playwright projects.
  const projects = suite === 'all' ? [] : ['smoke', 'a11y'];
  if (suite === 'main') projects.push('chromium', 'mobile');
  await run(
    'exec',
    'playwright',
    'test',
    ...projects.map((name) => `--project=${name}`),
    '--workers=2',
  );
}
