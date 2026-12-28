import { expect, test } from '@playwright/test';

test('the feedback server function can be retried without losing a draft', async ({ page }) => {
  await page.goto('/');
  const name = page.getByLabel('Name', { exact: true });
  const message = page.getByLabel('Message', { exact: true });
  const submit = page.getByRole('button', { name: 'Submit feedback' });
  await name.fill('Ada');
  await message.fill('Check the case list on a phone.');
  await page.route('**/_serverFn/**', (route) => route.abort(), { times: 1 });
  await submit.click();
  await expect(page.getByRole('alert')).toContainText('Please try again');
  await expect(message).toHaveValue('Check the case list on a phone.');
  const responsePromise = page.waitForResponse(
    (response) => response.request().method() === 'POST' && response.url().includes('/_serverFn/'),
  );
  await submit.click();
  expect((await responsePromise).ok()).toBe(true);
  await expect(page.getByRole('status')).toContainText('Thanks, Ada');
  await expect(message).toHaveValue('');
});

test('a failed status refresh keeps the last result and allows retry', async ({ page }) => {
  await page.goto('/foundation');
  const stamp = page.locator('time');
  const refresh = page.getByRole('button', { name: 'Refresh' });
  await expect(stamp).toHaveAttribute('datetime', /Z$/);
  const previous = await stamp.getAttribute('datetime');
  if (!previous) throw new Error('Missing server status timestamp');
  await page.route('**/_serverFn/**', (route) => route.abort());
  await refresh.click();
  await expect(refresh).toBeDisabled();
  await expect(page.getByRole('alert')).toContainText('Refresh failed');
  await expect(stamp).toHaveAttribute('datetime', previous);
  await page.unroute('**/_serverFn/**');
  await refresh.click();
  await expect(stamp).not.toHaveAttribute('datetime', previous);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test.describe('before JavaScript loads', () => {
  test.use({ javaScriptEnabled: false });
  test('server-rendered links work and actions wait for handlers', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Submit feedback' })).toBeDisabled();
    await expect(page.getByLabel('Message', { exact: true })).toBeDisabled();
    await page.getByRole('link', { name: 'Open console' }).click();
    await expect(page.getByRole('button', { name: 'Open command palette' })).toBeDisabled();
    await page.getByRole('link', { name: 'My queue' }).click();
    await expect(page).toHaveURL(/\/console\/intake$/);
    await expect(page.getByRole('button', { name: 'Decline', exact: true })).toBeDisabled();
  });
});
