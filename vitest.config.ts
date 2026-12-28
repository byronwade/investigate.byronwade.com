import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '#': fileURLToPath(new URL('./src', import.meta.url)),
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    globals: false,
    passWithNoTests: false,
    // Reuse worker threads across isolated files instead of starting a Node process per suite.
    pool: 'threads',
    maxWorkers: 2,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'lcov'],
      reportsDirectory: './coverage',
      include: [
        'src/lib/**/*.{ts,tsx}',
        'src/components/ui/**/*.{ts,tsx}',
        'src/features/home/feedback-form.tsx',
        'src/hooks/**/*.{ts,tsx}',
      ],
      exclude: [
        'src/routeTree.gen.ts',
        'src/routes/**',
        'src/router.tsx',
        'src/components/site-*.tsx',
        // shadcn primitives installed for console — covered by usage, not unit thresholds yet
        'src/components/ui/avatar.tsx',
        'src/components/ui/command.tsx',
        'src/components/ui/dialog.tsx',
        'src/components/ui/dropdown-menu.tsx',
        'src/components/ui/scroll-area.tsx',
        'src/components/ui/sheet.tsx',
        'src/components/ui/tabs.tsx',
        'src/features/demo/**',
        'src/integrations/**',
        '**/*.d.ts',
        '**/index.ts',
      ],
      thresholds: {
        statements: 80,
        lines: 80,
        functions: 80,
        branches: 75,
      },
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'node',
          include: [
            'scripts/ci/**/*.test.mjs',
            'src/**/*.unit.test.{ts,tsx}',
            'src/lib/**/*.test.ts',
            'src/features/**/*.test.ts',
          ],
          exclude: ['src/**/*.component.test.ts', 'src/**/*.component.test.tsx'],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          environment: 'jsdom',
          include: [
            'src/**/*.integration.test.{ts,tsx}',
            'src/**/*.component.test.{ts,tsx}',
            'src/features/console/**/*.test.tsx',
            'src/test/**/*.test.{ts,tsx}',
          ],
          setupFiles: ['./src/test/setup.ts'],
        },
      },
    ],
  },
});
