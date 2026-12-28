import { expect, it, vi } from 'vitest';
import { verify } from './verification-plan.mjs';

it.each([
  [[], 'knip', ['smoke', 'a11y']],
  [['main'], 'knip', ['smoke', 'a11y', 'chromium', 'mobile']],
  [['all'], 'knip:full', []],
])('runs one build and one browser pass for %j', async (args, analysis, projects) => {
  const run = vi.fn();
  await verify(args, run);
  const steps = run.mock.calls;
  expect(steps.map(([name, tool]) => (name === 'exec' ? tool : name))).toEqual([
    'format:check',
    'check',
    'typecheck',
    'test:coverage',
    analysis,
    'madge',
    'build',
    'bundle:report',
    'perf',
    'playwright',
  ]);
  expect(steps.at(-1)).toEqual([
    'exec',
    'playwright',
    'test',
    ...projects.map((name) => `--project=${name}`),
    '--workers=2',
  ]);
});

it.each(['typecheck', 'test:coverage'])(
  'blocks the build if %s fails on a hosted runner',
  async (failed) => {
    const run = vi.fn(async (name) => {
      if (name === failed) throw new Error(failed);
    });
    await expect(verify([], run, { parallel: true })).rejects.toThrow(failed);
    expect(run).toHaveBeenCalledWith('typecheck');
    expect(run).toHaveBeenCalledWith('test:coverage');
    expect(run).not.toHaveBeenCalledWith('build');
  },
);

it('waits for both concurrent checks before continuing', async () => {
  const types = Promise.withResolvers();
  const coverage = Promise.withResolvers();
  const run = vi.fn((name) => {
    if (name === 'typecheck') return types.promise;
    if (name === 'test:coverage') {
      types.resolve();
      return coverage.promise;
    }
  });
  const result = verify([], run, { parallel: true });
  await types.promise;
  expect(run).not.toHaveBeenCalledWith('knip');
  coverage.resolve();
  await result;
  expect(run).toHaveBeenCalledWith('build');
});

it('rejects unsupported suites instead of silently running fewer tests', async () => {
  const run = vi.fn();
  await expect(verify(['unknown'], run)).rejects.toThrow('Usage');
  await expect(verify(['main', 'all'], run)).rejects.toThrow('Usage');
  expect(run).not.toHaveBeenCalled();
});
