import { expect, test } from '@playwright/test';

test('the console shares the theme and keeps Paper in its original palette', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' });
  await page.goto('/console/command-center');
  const main = page.locator('#console-main');
  await expect(main).toHaveCSS('color-scheme', 'dark');
  await expect(main).toHaveCSS('font-family', /Inter/);
  await page.getByRole('button', { name: 'Switch to light theme' }).click();
  await expect(main).toHaveCSS('color-scheme', 'light');
  await page.getByRole('button', { name: 'Switch to dark theme' }).click();
  await page.getByRole('banner').getByRole('link', { name: 'Paper reference' }).click();
  await expect(page.getByRole('heading', { name: 'Desk screen gallery' })).toBeVisible();
  await expect(page.locator('.console-app')).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(main).toHaveCSS('font-family', /Geist/);
  await page.goBack();
  await expect(main).toHaveCSS('color-scheme', 'dark');
});

test('a compact case keeps its title and both actions readable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/console/cases/northridge/overview');
  await expect(page.getByRole('heading', { level: 1, name: /Northridge/ })).toHaveCount(1);
  for (const name of ['Request approval', 'New lead']) {
    const action = page.locator('main').getByRole('link', { name, exact: true });
    await expect(action).toBeInViewport();
    await expect
      .poll(() =>
        action.evaluate(
          (el) => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().height >= 44,
        ),
      )
      .toBe(true);
  }
  await expect(page.getByRole('button', { name: 'New', exact: true })).toHaveCSS('height', '44px');
});

test('server status hydrates across time zones and refreshes in place', async ({
  browser,
  baseURL,
}) => {
  if (!baseURL) throw new Error('Playwright baseURL is required');
  const context = await browser.newContext({ baseURL, timezoneId: 'America/Los_Angeles' });
  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('/foundation');
    const stamp = page.locator('time');
    await expect(stamp).toHaveAttribute('datetime', /Z$/);
    const before = await stamp.getAttribute('datetime');
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(stamp).not.toHaveAttribute('datetime', before ?? '');
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});

test('the preview, queue and command selection have no left edge stripe', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 860 });
  async function checkSelection(selector: string) {
    const selection = page.locator(selector).first();
    await expect(selection).toBeVisible();
    const style = await selection.evaluate((element) => {
      const css = getComputedStyle(element);
      return {
        left: [css.borderLeftWidth, css.borderLeftStyle, css.borderLeftColor],
        right: [css.borderRightWidth, css.borderRightStyle, css.borderRightColor],
        shadow: css.boxShadow,
        background: css.backgroundColor,
      };
    });
    expect(style.left).toEqual(style.right);
    expect(style.shadow).not.toContain('inset');
    expect(style.background).not.toBe('rgba(0, 0, 0, 0)');
  }
  await page.goto('/');
  await checkSelection('.preview-inspector li[data-selected="true"]');
  await page.goto('/console/intake');
  await checkSelection('.console-row[aria-pressed="true"]');
  await page.getByRole('button', { name: 'Open command palette' }).click();
  await page.getByRole('combobox').press('ArrowDown');
  await checkSelection('[data-slot="command-item"][aria-selected="true"]');
});

test('Paper annotations keep their labels without a colored left edge', async ({ page }) => {
  await page.goto('/console/reference/video-review');
  const board = page.locator('[data-screen="video-review"]');
  await expect(board.getByText('A1 · gate opens', { exact: true })).toBeVisible();
  const accents = await board.locator('[style]').evaluateAll((nodes) =>
    nodes
      .filter((node) => {
        const style = getComputedStyle(node);
        return (
          Number.parseFloat(style.borderLeftWidth) > 1 &&
          style.borderLeftWidth !== style.borderRightWidth &&
          style.borderLeftColor !== 'rgba(0, 0, 0, 0)'
        );
      })
      .map((node) => node.textContent),
  );
  expect(accents).toEqual([]);
});

test('compact workspace wraps prompts and preserves drafts while inspecting artifacts', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/workspace');
  const main = page.getByRole('main');
  const draft = main.getByRole('textbox', { name: 'Investigative objective' });
  await expect(main.getByRole('heading', { name: /Northridge Harbor/ })).toBeVisible();
  const viewport = main.locator('[data-slot="scroll-area-viewport"]');
  await expect(main.getByRole('button', { name: /Open Photo Lab/ })).toBeVisible();
  await expect.poll(() => viewport.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
  await draft.fill('Keep this draft');
  const toggle = page.getByRole('button', { name: 'Artifacts', exact: true });
  await toggle.click();
  await expect(page.getByRole('tab', { name: /OCR · pier4_gate_manifest/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(draft).toHaveValue('Keep this draft');
  await page.setViewportSize({ width: 1100, height: 800 });
  await toggle.click();
  await page.getByRole('button', { name: 'Back to workspace', exact: true }).click();
  await expect(draft).toHaveValue('Keep this draft');
});
