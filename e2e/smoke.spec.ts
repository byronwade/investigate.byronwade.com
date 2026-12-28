import { expect, test } from '@playwright/test';

test('application starts and home route renders', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/serious foundation/i);
  await expect(page.getByRole('navigation', { name: 'Primary' })).toBeVisible();
});

test('console redirects to command center', async ({ page }) => {
  await page.goto('/console');
  await expect(page).toHaveURL(/\/console\/command-center/);
  await expect(page.getByRole('heading', { name: /Good morning/i })).toBeVisible();
});

test('console case overview remains reachable', async ({ page }) => {
  await page.goto('/console/cases/northridge/overview');
  await expect(page.getByRole('heading', { name: /Northridge/i })).toBeVisible();
});

test('console mobile navigation opens agency destinations', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/console/command-center');
  await expect(page.getByRole('navigation', { name: /agency primary/i })).toBeVisible();
  await page.getByRole('button', { name: /^More$/i }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page
    .getByRole('dialog')
    .getByRole('link', { name: /^Cases$/i })
    .click();
  await expect(page).toHaveURL(/\/console\/cases$/);
  await expect(page.getByRole('textbox', { name: /filter cases/i })).toBeVisible();
  await expect(page.getByText(/\d+ open/i)).toBeVisible();
});

test('console intake actions confirm with status feedback', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/console/intake');
  await page.getByRole('button', { name: /^Decline$/i }).click();
  await expect(page.getByRole('status')).toContainText(/Declined/i);
});

test('workspace conversational harness renders and opens dynamic artifact tabs', async ({
  page,
}) => {
  await page.goto('/workspace');
  await expect(page.getByRole('heading', { name: /Northridge Harbor/i })).toBeVisible();
  await expect(page.getByRole('tab', { name: /OCR · pier4_gate_manifest/i })).toBeVisible();
  await page
    .getByRole('textbox', { name: /Investigative objective/i })
    .fill('verify integrity hashes');
  await page.getByRole('button', { name: /^Run$/i }).click();
  await expect(page.getByRole('tab', { name: /Custody & Integrity/i })).toBeVisible();
});
