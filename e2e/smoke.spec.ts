import { expect, test } from '@playwright/test';

// Use a fresh Chromium context per route. Byte totals are stable across machines and load.
const startupBudgets = [
  { path: '/', kib: 450 },
  { path: '/foundation', kib: 450 },
  { path: '/console/command-center', kib: 600 },
  { path: '/console/cases/northridge/overview', kib: 600 },
];

for (const { path, kib } of startupBudgets) {
  test(`${path} hydrates within the startup budget without loading Paper or workspace chunks`, async ({
    page,
  }) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    await expect(page.getByRole('button', { name: /Switch to .* theme/ })).toBeEnabled();
    const startup = await page.evaluate(() => {
      const resources = performance.getEntriesByType('resource');
      let bytes = 0;
      for (const entry of resources) {
        if (
          entry instanceof PerformanceResourceTiming &&
          /\.m?js$/.test(new URL(entry.name).pathname)
        ) {
          bytes += entry.decodedBodySize;
        }
      }
      return {
        bytes,
        deferred: resources
          .filter((entry) => /\/assets\/(?:paper|workspace)\//.test(entry.name))
          .map((entry) => entry.name),
      };
    });
    expect(startup.deferred).toEqual([]);
    expect(startup.bytes).toBeGreaterThan(0);
    expect(startup.bytes).toBeLessThanOrEqual(kib * 1024);
  });
}

test('application starts and home route renders', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/See the whole case/i);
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
  await expect(page.getByRole('region', { name: 'Dynamic artifact runtime' })).toHaveCSS(
    'border-left-width',
    '0px',
  );
  await expect(page.getByRole('heading', { name: /Northridge Harbor/i })).toBeVisible();
  await expect(page.getByRole('tab', { name: /OCR · pier4_gate_manifest/i })).toBeVisible();
  await page
    .getByRole('textbox', { name: /Investigative objective/i })
    .fill('verify integrity hashes');
  await page.getByRole('button', { name: /^Run$/i }).click();
  await expect(page.getByRole('tab', { name: /Custody & Integrity/i })).toBeVisible();
});

test('research portal routes, catalog endpoint, and missing manifest behave correctly', async ({
  page,
  request,
}) => {
  await page.goto('/');
  await page
    .getByRole('navigation', { name: 'Primary' })
    .getByRole('link', { name: 'Research' })
    .click();
  await expect(page).toHaveURL(/\/research$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Evidence before claims/i);

  const revision = await page
    .locator('[data-research-revision]')
    .first()
    .getAttribute('data-research-revision');
  expect(revision).toMatch(/^[a-f0-9]{64}$/);

  const catalogRes = await request.get('/research/catalog.json');
  expect(catalogRes.status()).toBe(200);
  const catalogJson = (await catalogRes.json()) as { revision: string };
  expect(catalogJson.revision).toBe(revision);

  const manifestRes = await request.get('/research/INV-RES-0001/v/1/manifest.json');
  expect(manifestRes.status()).toBe(404);

  for (const sub of ['/findings', '/experiments', '/timeline', '/roadmap', '/INV-RES-0001']) {
    await page.goto(`/research${sub}`);
    await expect(page.locator('[data-research-revision]').first()).toHaveAttribute(
      'data-research-revision',
      revision ?? '',
    );
  }
  await expect(page.getByRole('heading', { level: 1 })).toContainText(/Proposed question/i);
});
