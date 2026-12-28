import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

async function checkPage(page: Page) {
  await page.evaluate(() => document.fonts.ready);
  const { violations } = await new AxeBuilder({ page }).analyze();
  const serious = violations.filter(({ impact }) => impact === 'serious' || impact === 'critical');
  expect(serious, JSON.stringify(serious, null, 2)).toEqual([]);
}

for (const route of ['/', '/foundation', '/console/cases/northridge/overview']) {
  test(`${route} has no serious or critical axe violations`, async ({ page }) => {
    await page.goto(route);
    await checkPage(page);
  });
}

test('dark command center and keyboard search are accessible', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/console/command-center');
  const open = page.getByRole('button', { name: 'Open command palette' });
  await expect(open).toBeEnabled();
  await checkPage(page);
  await open.click();
  await expect(page.getByRole('combobox')).toBeFocused();
  await checkPage(page);
});

test('compact leads board is reachable and scrollable by keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/console/cases/northridge/leads');
  const board = page.getByRole('region', { name: 'Leads by status' });
  const next = board.getByRole('link', { name: 'Next column, Active' });
  await next.focus();
  await page.keyboard.press('Enter');
  await expect(board.getByRole('region', { name: 'Active' })).toBeFocused();
  await expect.poll(() => board.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await page.keyboard.press('Tab');
  await expect(board.getByRole('link', { name: 'Previous column, Triage' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(board.getByRole('region', { name: 'Triage' })).toBeFocused();
  await checkPage(page);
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

test('research overview has no serious or critical axe violations', async ({ page }) => {
  await page.goto('/research');
  await checkPage(page);
});

test('research findings has no serious or critical axe violations', async ({ page }) => {
  await page.goto('/research/findings');
  await checkPage(page);
});

test('case chat, search results and the source inspector are accessible', async ({ page }) => {
  await page.goto('/console/cases/northridge/chat');
  const field = page.getByRole('textbox', { name: 'Ask the case' });
  await expect(field).toBeEnabled();
  await checkPage(page);
  await field.fill('Invoice 8812');
  await field.press('Enter');
  const citation = page.getByRole('button', { name: /Inspect DE-1183/ });
  await expect(citation).toBeVisible();
  await checkPage(page);
  await citation.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await checkPage(page);
});

test('console people route with treg OSINT panel has no serious or critical axe violations', async ({
  page,
}) => {
  await page.goto('/console/cases/northridge/people');
  await page.getByRole('region', { name: /external people research/i }).waitFor();
  await checkPage(page);
});
