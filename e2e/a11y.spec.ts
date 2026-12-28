import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

test('home route has no serious or critical axe violations', async ({ page }) => {
  await page.goto('/');
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
});

test('foundation route has no serious or critical axe violations', async ({ page }) => {
  await page.goto('/foundation');
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
});

test('workspace route has no serious or critical axe violations', async ({ page }) => {
  await page.goto('/workspace');
  await page.getByRole('heading', { name: /Northridge Harbor/i }).waitFor();
  const results = await new AxeBuilder({ page }).analyze();
  const serious = results.violations.filter(
    (v) => v.impact === 'serious' || v.impact === 'critical',
  );
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
});
