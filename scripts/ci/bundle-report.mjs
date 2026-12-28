#!/usr/bin/env node
import { statSync } from 'node:fs';
import { assetsDir, cssFiles, jsFiles, sum } from './client-assets.mjs';

const jsBytes = sum(jsFiles);
const cssBytes = sum(cssFiles);
const largestJs = jsFiles
  .map((file) => ({ file, size: statSync(file).size }))
  .sort((a, b) => b.size - a.size)[0];

console.info('Bundle report');
console.info(`  assets dir: ${assetsDir}`);
console.info(`  js files: ${jsFiles.length} (${(jsBytes / 1024).toFixed(1)} KiB)`);
console.info(`  css files: ${cssFiles.length} (${(cssBytes / 1024).toFixed(1)} KiB)`);
if (largestJs) {
  console.info(`  largest js: ${largestJs.file} (${(largestJs.size / 1024).toFixed(1)} KiB)`);
}
