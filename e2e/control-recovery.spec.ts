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
  test(`the ${chunk} works again after a temporary outage without losing input`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 840 });
    const asset = `**/assets/${chunk}-*.js*`;
    await page.route(asset, (route) => route.abort('connectionreset'));
    await page.goto('/console/cases');
    const trigger = page.getByRole('button', { name, exact: true });
    const filter = page.getByRole('textbox', { name: 'Filter cases' });
    await expect(trigger).toBeEnabled();
    await filter.fill('Northridge');
    await trigger.click();
    const recovery = page.getByRole('dialog', { name: 'Quick links' });
    await expect(recovery).toBeVisible();
    await recovery.getByRole('button', { name: 'Keep working' }).click();
    await expect(trigger).toBeFocused();
    await page.unroute(asset);
    await trigger.click();
    const restored =
      chunk === 'new-menu'
        ? page.getByRole('menuitem', { name: 'New lead' })
        : page.getByRole('dialog', { name: chunk === 'mobile-nav' ? 'More' : 'Command palette' });
    await expect(restored).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(trigger).toBeFocused();
    await expect(filter).toHaveValue('Northridge');
  });

  test(`an interrupted ${chunk} download keeps the workspace usable`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: 840 });
    await page.route(`**/assets/${chunk}-*.js*`, (route) => route.abort('connectionreset'));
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

test('a failed palette preload can recover on the first activation', async ({ page }) => {
  const asset = '**/assets/command-palette-*.js*';
  await page.route(asset, (route) => route.abort('connectionreset'));
  await page.goto('/console/cases');
  const trigger = page.getByRole('button', { name: 'Open command palette' });
  await expect(trigger).toBeEnabled();
  const failed = page.waitForEvent('console', (message) =>
    message.text().includes('Console control unavailable commands'),
  );
  await trigger.focus();
  await failed;
  await page.unroute(asset);
  await trigger.press('Enter');
  await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeVisible();
  await expect(page.getByRole('dialog', { name: 'Quick links' })).toHaveCount(0);
});
