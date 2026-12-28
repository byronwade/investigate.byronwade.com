#!/usr/bin/env node
import { readdirSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { assetsDir, cssFiles, jsFiles, sum } from './client-assets.mjs';

const BUDGETS = {
  totalJs: 900 * 1024,
  workspaceJs: 200 * 1024,
  totalCss: 120 * 1024,
  largestJsChunk: 450 * 1024,
};

// Use source-based output paths. A live route and its archived artboard can share a slug.
const archiveDir = join(assetsDir, 'paper');
const paper = jsFiles.filter((file) => dirname(file) === archiveDir);
const workspaceDir = join(assetsDir, 'workspace');
const workspace = jsFiles.filter((file) => dirname(file) === workspaceDir);
const workspaceJs = sum(workspace);
const budgetedJsFiles = jsFiles.filter(
  (file) => dirname(file) !== archiveDir && dirname(file) !== workspaceDir,
);
const totalJs = sum(budgetedJsFiles);
const deferredJs = sum(paper);
const totalCss = sum(cssFiles);
const largestJs = Math.max(0, ...budgetedJsFiles.map((f) => statSync(f).size));

/** @type {string[]} */
const failures = [];
if (!budgetedJsFiles.length || !cssFiles.length) failures.push('Missing working client assets');
if (
  paper.length !==
  readdirSync('src/features/console/screens/paper').filter((file) => file.endsWith('.tsx')).length
)
  failures.push('Expected one deferred chunk per Paper artboard');
if (totalJs > BUDGETS.totalJs) failures.push(`total JS ${totalJs} > ${BUDGETS.totalJs}`);
if (workspace.length !== 1 || workspaceJs === 0) {
  failures.push('Expected one deferred workspace shell chunk');
}
if (workspaceJs > BUDGETS.workspaceJs) {
  failures.push(`workspace lazy JS ${workspaceJs} > ${BUDGETS.workspaceJs}`);
}
if (totalCss > BUDGETS.totalCss) failures.push(`total CSS ${totalCss} > ${BUDGETS.totalCss}`);
if (largestJs > BUDGETS.largestJsChunk) {
  failures.push(`largest JS chunk ${largestJs} > ${BUDGETS.largestJsChunk}`);
}

console.info('Performance budget check');
console.info(
  `  total JS (shared/entry): ${(totalJs / 1024).toFixed(1)} KiB / ${(BUDGETS.totalJs / 1024).toFixed(0)} KiB`,
);
console.info(
  `  workspace lazy JS (/workspace): ${(workspaceJs / 1024).toFixed(1)} KiB / ${(BUDGETS.workspaceJs / 1024).toFixed(0)} KiB`,
);
console.info(
  `  deferred console screens: ${(deferredJs / 1024).toFixed(1)} KiB (${paper.length} artboards, excluded from total)`,
);
console.info(
  `  total CSS: ${(totalCss / 1024).toFixed(1)} KiB / ${(BUDGETS.totalCss / 1024).toFixed(0)} KiB`,
);
console.info(
  `  largest JS: ${(largestJs / 1024).toFixed(1)} KiB / ${(BUDGETS.largestJsChunk / 1024).toFixed(0)} KiB`,
);

if (failures.length) {
  console.error(`Budget exceeded:\n${failures.map((f) => `  - ${f}`).join('\n')}`);
  process.exit(1);
}

console.info('Performance budgets passed.');
