import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  entry: [
    'src/router.tsx',
    'src/routes/**/*.{ts,tsx}',
    'src/desktop/main.tsx',
    'src/operator/index.tsx',
    'scripts/**/*.{mjs,ts}',
    'e2e/**/*.ts',
    'src/styles.css',
  ],
  project: ['src/**/*.{ts,tsx,css}', 'scripts/**/*.{mjs,ts}', 'e2e/**/*.ts'],
  ignoreDependencies: [
    // Invoked as a CLI binary from scripts/ci/verify.mjs.
    'madge',
  ],
  vite: true,
};

export default config;
