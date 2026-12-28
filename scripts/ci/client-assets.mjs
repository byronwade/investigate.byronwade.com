import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const assetsDir = [
  '.output/public/_build/assets',
  '.output/public/assets',
  'dist/client/assets',
].find((dir) => existsSync(dir));
if (!assetsDir) throw new Error('No client assets found. Run pnpm build first.');

export { assetsDir };

const files = readdirSync(assetsDir, { recursive: true, encoding: 'utf8' }).map((file) =>
  join(assetsDir, file),
);
export const jsFiles = files.filter((file) => file.endsWith('.js'));
export const cssFiles = files.filter((file) => file.endsWith('.css'));
export const sum = (paths) => paths.reduce((bytes, path) => bytes + statSync(path).size, 0);
