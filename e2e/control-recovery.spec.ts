import { expect, test } from '@playwright/test';

for (const [chunk, name, width, destination, path] of [
  [
    'command-palette',
    'Open command palette',
    1280,
    'Timeline',
    '/console/cases/northridge/timeline',
  ],
  ['new-menu', 'New', 1280, 'New evidence', '/console/cases/northridge/evidence'],
  ['mobile-nav', 'More', 390, 'Intake', '/console/intake'],
] as const) {
  test(`an interrupted ${chunk} download keeps the workspace usable`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: 840 });
    await page.route(`**/assets/${chunk}-*.js`, (route) => route.abort('connectionreset'));
    await page.goto('/console/cases');

    const filter = page.getByRole('textbox', { name: 'Filter cases' });
    const trigger = page.getByRole('button', { name, exact: true });
    await expect(trigger).toBeEnabled();
    await filter.fill('Northridge');
    await trigger.click();
    const recovery = page.getByRole('dialog', { name: 'Quick links' });
    const dismiss = recovery.getByRole('button', { name: 'Keep working' });
    await expect(dismiss).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(filter).toHaveValue('Northridge');

    await trigger.click();
    await dismiss.click();
    await expect(trigger).toBeFocused();
    await expect(filter).toHaveValue('Northridge');
    await trigger.click();
    if (chunk !== 'new-menu') {
      const search = recovery.getByRole('searchbox', { name: 'Filter destinations' });
      await search.fill('no such page');
      await expect(recovery.getByText('No matching pages.')).toBeVisible();
      await search.fill(destination);
    }
    const link = recovery.getByRole('link', { name: destination, exact: true });
    await expect(link).toHaveAttribute('href', path);
    await link.click();
    await expect(page).toHaveURL(path);
    await expect(page.locator('#console-main')).toBeVisible();
    expect(errors).toEqual([]);
  });
}
