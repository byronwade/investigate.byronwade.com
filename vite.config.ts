import tailwindcss from '@tailwindcss/vite';
import { devtools } from '@tanstack/devtools-vite';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import viteReact from '@vitejs/plugin-react';
import { nitro } from 'nitro/vite';
import { visualizer } from 'rollup-plugin-visualizer';
import { defineConfig } from 'vite';

const isAnalyze = process.env.ANALYZE === 'true';

export default defineConfig(({ mode }) => ({
  resolve: { tsconfigPaths: true },
  server: { port: 3000 },
  build: { sourcemap: isAnalyze },
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            codeSplitting: {
              // Do not pull shared React dependencies into a lazy console chunk.
              includeDependenciesRecursively: false,
              groups: [
                // Keep the runtime stable across routes. Dialogs and the archive stay on demand.
                {
                  name: 'react',
                  test: /[\\/]node_modules[\\/](?:react-dom|react|scheduler)[\\/]/,
                  includeDependenciesRecursively: true,
                },
                {
                  name: 'router',
                  test: /[\\/]@tanstack[\\/](?:react-router|router-core|react-start|start-client-core|react-start-client|react-store|store)[\\/]/,
                  includeDependenciesRecursively: true,
                },
                {
                  name: 'console-ui',
                  test: /[\\/]src[\\/]features[\\/]console[\\/](?:shell[\\/](?!command-palette|mobile-nav|new-menu)|ui[\\/](?:console-(?:page|toast|action)|page-header|section-header|status-dot))/,
                },
                {
                  name: 'case-data',
                  test: /[\\/]src[\\/]features[\\/]console[\\/]data[\\/](?:getters|northridge|case-page-title)\.ts$/,
                },
                {
                  name: 'public-icons',
                  test: /[\\/]@phosphor-icons[\\/]react[\\/]dist[\\/](?:defs|csr)[\\/](?:ArrowRight|ArrowUpRight|Sun|Moon|MapTrifold|Users|Folder|SquaresFour|Tray)\./,
                },
                // Share only the refresh icon between Foundation and the workspace.
                {
                  name: 'refresh-icon',
                  test: /[\\/]@phosphor-icons[\\/]react[\\/]dist[\\/](?:defs|csr)[\\/]ArrowClockwise\./,
                },
                {
                  name: 'console-icons',
                  test: /[\\/]@phosphor-icons[\\/]react[\\/]dist[\\/](?:defs|csr)[\\/]/,
                  minShareCount: 2,
                },
              ],
            },
            // Keep each deferred budget tied to the source, even when route slugs overlap.
            chunkFileNames: ({ facadeModuleId }) => {
              const source = facadeModuleId?.replaceAll('\\', '/');
              if (source?.includes('/src/features/console/screens/paper/')) {
                return 'assets/paper/[name]-[hash].js';
              }
              if (source?.endsWith('/src/features/workspace/workspace-shell.tsx')) {
                return 'assets/workspace/[name]-[hash].js';
              }
              return 'assets/[name]-[hash].js';
            },
          },
        },
      },
    },
  },
  plugins: [
    devtools(),
    nitro({
      ...(mode === 'node'
        ? { preset: 'node_server' }
        : process.env.VERCEL || process.env.NITRO_PRESET
          ? {}
          : { preset: 'cloudflare_module', minify: true, cloudflare: { deployConfig: false } }),
      rollupConfig: { external: [/^@sentry\//] },
    }),
    tailwindcss(),
    tanstackStart({
      router: {
        codeSplittingOptions: {
          splitBehavior: ({ routeId }) => {
            // Case and media titles use local fixtures. Load them in the same chunk as the view.
            if (routeId.startsWith('/console/cases/') || routeId.includes('/media/')) {
              return [['loader', 'component']];
            }
            return undefined;
          },
        },
      },
    }),
    viteReact(),
    isAnalyze
      ? visualizer({
          filename: 'bundle-stats.html',
          gzipSize: true,
          brotliSize: true,
          open: false,
        })
      : undefined,
  ],
}));
