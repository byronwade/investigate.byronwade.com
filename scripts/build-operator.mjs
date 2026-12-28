// Standalone private operator entry point. No TanStack route, public directory, or Worker binding.
import { copyFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { build } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
const target = resolve(root, 'target/operator');
const virtualId = 'virtual:operator-entry';
const resolvedId = `\0${virtualId}`;

await mkdir(target, { recursive: true });
await build({
  root,
  configFile: false,
  logLevel: 'warn',
  resolve: {
    alias: {
      '#': resolve(root, 'src'),
      '@': resolve(root, 'src'),
    },
  },
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [
    {
      name: 'investigate-operator-entry',
      resolveId(id) {
        if (id === virtualId) return resolvedId;
        return undefined;
      },
      load(id) {
        if (id === resolvedId) {
          return 'import "#/styles.css";\nimport "#/operator/index.tsx";\n';
        }
        return undefined;
      },
    },
    tailwindcss(),
    react(),
  ],
  build: {
    outDir: target,
    emptyOutDir: true,
    copyPublicDir: false,
    minify: true,
    target: 'es2022',
    cssCodeSplit: false,
    rollupOptions: {
      input: virtualId,
      output: {
        format: 'iife',
        entryFileNames: 'app.js',
        assetFileNames: (info) =>
          info.names?.some((name) => name.endsWith('.css')) ? 'app.css' : '[name][extname]',
      },
    },
  },
});
await copyFile(resolve(root, 'src/operator/index.html'), resolve(target, 'index.html'));
