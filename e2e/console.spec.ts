import { expect, test } from '@playwright/test';

test('command palette filters, restores focus on Escape and navigates by keyboard', async ({
  page,
}) => {
  await page.goto('/console/command-center');
  const opener = page.getByRole('button', { name: 'Open command palette' });
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'Command palette' });
  const search = dialog.getByRole('combobox');
  await expect(search).toBeFocused();
  await search.fill('no destination matches this');
  await expect(dialog.getByText('No matching commands.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(opener).toBeFocused();
  await page.keyboard.press('Control+k');
  await expect(search).toBeFocused();
  await search.fill('timeline');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/console\/cases\/northridge\/timeline$/);
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('#console-main')).toBeFocused();
  await expect(page).toHaveTitle(/Timeline · Northridge/);
});

test('case list filtering, creation menu, inspector and return navigation stay in sync', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/console/cases');
  const filter = page.getByRole('textbox', { name: 'Filter cases' });
  await filter.fill('no case matches');
  await expect(page.getByText('No matching cases')).toBeVisible();
  await filter.fill('Northridge');
  await page
    .locator('main')
    .getByRole('link', { name: /Northridge/ })
    .click();
  const inspector = page.getByRole('complementary', { name: 'Inspector' });
  await expect(inspector).toContainText('Techniques at this level');
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await page.getByRole('menuitem', { name: 'New evidence' }).click();
  await expect(page).toHaveURL(/\/northridge\/evidence$/);
  await expect(inspector).toHaveCount(0);
  await expect(page.getByText(/Dell latitude laptop/i).last()).toBeVisible();
  await page.goBack();
  await expect(inspector).toBeVisible();
});

test('the inspector is present in the server response without JavaScript', async ({ request }) => {
  const response = await request.get('/console/cases/northridge/overview');
  expect(response.ok()).toBe(true);
  const html = await response.text();
  expect(html).toMatch(/<aside[^>]*aria-label="Inspector"[^>]*>[\s\S]*Techniques at this level/);
  expect(html).not.toContain('/assets/paper/');
});

test('More and the top bar use the same theme after a resize', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' });
  await page.goto('/console/command-center');
  const more = page.getByRole('button', { name: 'More', exact: true });
  await more.click();
  const dialog = page.getByRole('dialog', { name: 'More' });
  await dialog.getByRole('button', { name: 'Switch to dark theme' }).click();
  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.getByRole('banner').getByRole('button', { name: 'Switch to light theme' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('map and incident list agree on the selected site and available action', async ({ page }) => {
  await page.goto('/console/incidents');
  const depot = page.getByRole('button', { name: 'Halstead depot', exact: true });
  await depot.click();
  await expect(depot).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('link', { name: 'Open scene package' })).toHaveCount(0);
  await page.getByRole('button', { name: /Northridge Township Hall.+11 Feb/ }).click();
  await expect(
    page.getByRole('button', { name: 'Northridge Township Hall', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('link', { name: 'Open scene package' }).click();
  await expect(page).toHaveURL(/\/northridge\/scene$/);
  await expect(page.getByRole('heading', { name: 'Photo anchors' })).toBeVisible();
});

test('public controls work without persistent storage and honor system changes', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Storage unavailable', 'SecurityError');
      },
    });
  });
  await page.goto('/');
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await page.getByRole('link', { name: 'Open console' }).click();
  await expect(page.locator('#console-main')).toBeFocused();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('a missing case offers the existing Northridge recovery link', async ({ page }) => {
  await page.goto('/console/cases/unknown/overview');
  await expect(
    page.getByRole('heading', { name: 'No case matches this identifier' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Open Northridge overview' }).click();
  await expect(page).toHaveURL(/\/northridge\/overview$/);
});

test('New opens on the first keyboard action and returns focus on Escape', async ({ page }) => {
  await page.goto('/console/command-center');
  const create = page.getByRole('button', { name: 'New', exact: true });
  await expect(create).toBeEnabled();
  await create.focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('menuitem', { name: 'New lead' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(create).toBeFocused();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'New interview' }).click();
  await expect(page).toHaveURL(/northridge\/interview$/);
  await expect(page.locator('#console-main')).toBeFocused();
});

test('the New menu leaves focus in the case after it finishes closing', async ({ page }) => {
  await page.goto('/console/cases/northridge/overview');
  const trigger = page.getByRole('button', { name: 'New', exact: true });
  await trigger.click();
  await page.getByRole('menuitem', { name: 'New interview' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Interview transcript' })).toBeVisible();
  await expect(page.locator('[data-slot="dropdown-menu-content"]')).toHaveCount(0);
  await expect(page.locator('#console-main')).toBeFocused();
  await trigger.click();
  await expect(page.getByRole('menuitem', { name: 'New lead' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
});

for (const control of ['Command palette', 'More'] as const) {
  test(`${control} restores focus when choosing the current page`, async ({ page }) => {
    const palette = control === 'Command palette';
    await page.setViewportSize({ width: palette ? 1280 : 390, height: 844 });
    await page.goto('/console/command-center');
    const trigger = page.getByRole('button', {
      name: palette ? 'Open command palette' : 'More',
      exact: true,
    });
    await trigger.click();
    const dialog = page.getByRole('dialog', { name: control });
    if (palette) {
      const search = dialog.getByRole('combobox');
      await expect(search).toBeFocused();
      await search.fill('Command center');
      await search.press('Enter');
    } else {
      await dialog.getByRole('link', { name: 'Command center', exact: true }).click();
    }
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL('/console/command-center');
    await expect(trigger).toBeFocused();
  });
}
