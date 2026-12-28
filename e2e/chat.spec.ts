import { expect, type Page, test } from '@playwright/test';

const chat = '/console/cases/northridge/chat';
const input = (page: Page) => page.getByRole('textbox', { name: 'Ask the case' });
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test.describe('before JavaScript is ready', () => {
  test.use({ javaScriptEnabled: false });
  test('console action bars wait for handlers while case links work', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(chat);
    await expect(input(page)).toBeDisabled();
    await expect(button(page, 'Open command palette')).toBeDisabled();
    await expect(button(page, 'Thread history')).toBeDisabled();
    await expect(button(page, 'New thread')).toBeDisabled();
    await expect(button(page, 'More')).toBeDisabled();
    await expect(page.getByRole('link', { name: 'Evidence', exact: true })).toHaveAttribute(
      'href',
      '/console/cases/northridge/evidence',
    );
    await page.goto('/console/intake');
    await expect(button(page, 'Decline')).toBeDisabled();
    await expect(button(page, 'Refer')).toBeDisabled();
  });
});

test('a case question from the command palette stays unsent and out of the URL', async ({
  page,
}) => {
  await page.goto('/console/command-center');
  await expect(page.getByRole('link', { name: 'Task an assistant' })).toHaveAttribute('href', chat);
  await button(page, 'Open command palette').click();
  await page.getByRole('combobox').fill('Why was invoice 8812 flagged?');
  await page.getByText('Draft in case chat').click();
  await expect(page).toHaveURL(chat);
  await expect(input(page)).toHaveValue('Why was invoice 8812 flagged?');
  await expect(page.getByRole('log')).toHaveCount(0);
  await input(page).press('Enter');
  const log = page.getByRole('log');
  await expect(log).toContainText('11 days');
  const citation = log.getByRole('button', { name: /Inspect DE-1183/ });
  await citation.click();
  await expect(page.getByRole('dialog')).toContainText('Vendor invoice 8812');
  await page.keyboard.press('Escape');
  await expect(citation).toBeFocused();
  await citation.click();
  await page.getByRole('link', { name: 'Open Evidence', exact: true }).click();
  await expect(page).toHaveURL('/console/cases/northridge/evidence');
  await page.goBack();
  await expect(page.getByRole('log')).toContainText('11 days');
});

test('keyboard selection, editing and searchable history preserve the original and its draft', async ({
  page,
}) => {
  await page.goto(chat);
  const field = input(page);
  await field.fill('@badge');
  await expect(page.getByRole('listbox')).toBeVisible();
  await field.press('ArrowDown');
  await field.press('Enter');
  await expect(button(page, 'Remove EV-0091')).toBeVisible();
  await field.fill('Check this record');
  await field.press('Enter');
  await expect(page.getByRole('log')).toContainText('Badge-access log');
  await expect(page.getByRole('log')).not.toContainText('Dunn');
  await field.fill('Unsaved follow-up');
  await button(page, 'Edit as new branch').click();
  await expect(field).toHaveValue('Check this record');
  await button(page, 'Remove EV-0091').click();
  await field.fill('/time');
  await field.press('Enter');
  await expect(field).toHaveValue('Build a timeline of this case');
  await field.press('Enter');
  await expect(page.getByRole('log')).toContainText('09:41');
  await button(page, 'Return to original thread').click();
  await expect(field).toHaveValue('Unsaved follow-up');
  await page.reload();
  await expect(field).toHaveValue('Unsaved follow-up');
  await button(page, 'Thread history').click();
  await page.getByRole('textbox', { name: 'Search threads' }).fill('09:41');
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Branch/ })
    .click();
  await expect(page.getByRole('log')).toContainText('09:41');
  await expect(page.getByRole('log')).not.toContainText('Badge-access log');
  await button(page, 'Previous version').click();
  await expect(field).toHaveValue('Unsaved follow-up');
  await expect(page.getByRole('log')).toContainText('Badge-access log');
  await button(page, 'Next version').click();
  await expect(page.getByRole('log')).toContainText('09:41');
  await expect(field).toHaveValue('');
});

test('thread management keeps renamed drafts and confirms deletion', async ({ page }) => {
  await page.goto(chat);
  const field = input(page);
  await field.fill('Question to come back to');
  await button(page, 'Thread history').click();
  await button(page, 'Rename thread').click();
  const name = page.getByRole('textbox', { name: 'Thread name' });
  await name.fill('Vendor follow-up');
  await name.press('Enter');
  await expect(name).toHaveCount(0);
  await page.keyboard.press('Escape');
  await button(page, 'New thread').click();
  await expect(field).toHaveValue('');
  await button(page, 'Thread history').click();
  const saved = page.getByRole('dialog').getByRole('button', { name: /Vendor follow-up/ });
  await saved.click();
  await expect(field).toHaveValue('Question to come back to');
  await button(page, 'Thread history').click();
  await button(page, 'Delete thread').click();
  await button(page, 'Cancel').click();
  await expect(saved).toBeVisible();
  await button(page, 'Delete thread').click();
  await button(page, 'Delete').click();
  await expect(saved).toHaveCount(0);
  await page.reload();
  await expect(field).toHaveValue('');
  await expect(field).toBeEnabled();
});

test('keyboard page commands still navigate and new questions remain drafts', async ({ page }) => {
  await page.goto(chat);
  await expect(input(page)).toBeEnabled();
  await page.keyboard.press('Control+k');
  const command = page.getByRole('combobox');
  await command.fill('Evidence');
  await command.press('Enter');
  await expect(page).toHaveURL('/console/cases/northridge/evidence');
  await page.keyboard.press('Control+k');
  await command.fill('What about invoice 8812?');
  await command.press('Enter');
  await expect(page).toHaveURL(chat);
  await expect(input(page)).toHaveValue('What about invoice 8812?');
  await expect(page.getByRole('log')).toHaveCount(0);
});

test('small screens keep message actions above the composer and mobile navigation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(chat);
  const field = input(page);
  await page.getByRole('button', { name: /invoice 8812 flagged/ }).click();
  await button(page, 'Send question').click();
  await button(page, 'Follow up on these sources').click();
  await expect(button(page, 'Remove DE-1183')).toBeVisible();
  await field.fill('Compare the related records');
  await field.press('Enter');
  const log = page.getByRole('log');
  await expect(log.getByRole('article')).toHaveCount(2);
  await expect(log.getByRole('button', { name: 'Copy answer with sources' }).last()).toBeInViewport(
    { ratio: 1 },
  );
  await expect(button(page, 'Send question')).toBeInViewport({ ratio: 1 });
  const form = page.getByRole('form', { name: 'Case question' });
  const nav = page.getByRole('navigation', { name: 'Case primary' });
  expect(await form.evaluate((e) => e.getBoundingClientRect().bottom)).toBeLessThanOrEqual(
    await nav.evaluate((e) => e.getBoundingClientRect().top),
  );
  await field.fill('x'.repeat(4000));
  await page.setViewportSize({ width: 320, height: 568 });
  expect(
    await button(page, 'Send question').evaluate((e) => e.getBoundingClientRect().right),
  ).toBeLessThanOrEqual(await form.evaluate((e) => e.getBoundingClientRect().right));
  await button(page, 'Send question').click();
  await expect(log.getByRole('article')).toHaveCount(3);
  await expect(log).toContainText('No matching records');
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(320);
  await log.evaluate((el) => el.parentElement?.scrollTo(0, 0));
  await button(page, 'Jump to latest').click();
  await expect(button(page, 'Jump to latest')).toHaveCount(0);
});

test('unknown case cannot display the last case thread', async ({ page }) => {
  await page.goto(chat);
  await input(page).fill('Invoice 8812');
  await input(page).press('Enter');
  await expect(page.getByRole('log')).toContainText('11 days');
  await page.goto('/console/cases/not-a-case/chat');
  await expect(page.getByRole('link', { name: 'Open Northridge overview' })).toBeVisible();
  await expect(page.getByRole('log')).toHaveCount(0);
  await expect(page.getByText('Invoice 8812')).toHaveCount(0);
});

test('browser model setup requires confirmation and can be cancelled without losing a draft', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let state = 'downloadable';
    Object.defineProperty(window, 'LanguageModel', {
      value: {
        availability: async () => state,
        create: async ({
          monitor,
          signal,
        }: {
          monitor: (events: EventTarget) => void;
          signal: AbortSignal;
        }) => {
          const events = new EventTarget();
          monitor(events);
          events.dispatchEvent(new ProgressEvent('downloadprogress', { loaded: 42, total: 100 }));
          document.documentElement.dataset.setup = 'started';
          return new Promise((resolve, reject) => {
            signal.addEventListener(
              'abort',
              () => {
                document.documentElement.dataset.setup = 'cancelled';
                reject(signal.reason);
              },
              { once: true },
            );
            window.addEventListener(
              'finish-test-setup',
              () => {
                state = 'available';
                resolve({ destroy: () => {} });
              },
              { once: true, signal },
            );
          });
        },
        testModel: true,
      },
    });
  });
  await page.goto(chat);
  await input(page).fill('Save my draft');
  const chooseAI = async () => {
    await button(page, 'Case search').click();
    await page.getByRole('menuitem', { name: /On-device AI/ }).click();
  };
  await chooseAI();
  await expect(page.getByRole('dialog')).toContainText('download');
  await button(page, 'Cancel').click();
  await expect(page.locator('html')).not.toHaveAttribute('data-setup', 'started');
  await chooseAI();
  // Never trigger a real model download, even if the test double fails to load.
  expect(
    await page.evaluate(() => {
      const api: unknown = Reflect.get(window, 'LanguageModel');
      return !!api && typeof api === 'object' && 'testModel' in api && api.testModel === true;
    }),
  ).toBe(true);
  await button(page, 'Start setup').click();
  await expect(page.locator('html')).toHaveAttribute('data-setup', 'started');
  await expect(page.getByText('AI setup · 42%')).toBeVisible();
  await button(page, 'Case search').click();
  await page.getByRole('menuitem', { name: /Cancel setup/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-setup', 'cancelled');
  await chooseAI();
  await button(page, 'Start setup').click();
  await expect(page.locator('html')).toHaveAttribute('data-setup', 'started');
  await page.evaluate(() => window.dispatchEvent(new Event('finish-test-setup')));
  await expect(page.getByText(/On-device AI is ready/)).toBeVisible();
  await chooseAI();
  await expect(button(page, 'On-device AI')).toBeVisible();
  await expect(input(page)).toHaveValue('Save my draft');
  await expect(page.getByRole('log')).toHaveCount(0);
});

test('Stop releases the composer when a browser model check stalls', async ({ page }) => {
  await page.addInitScript(() => {
    let ready = true;
    Object.defineProperty(window, 'LanguageModel', {
      value: {
        availability: async () => {
          if (!ready) return new Promise(() => {});
          ready = false;
          return 'available';
        },
        create: () => {
          throw new Error('Unexpected session');
        },
      },
    });
  });
  await page.goto(chat);
  await button(page, 'Case search').click();
  await page.getByRole('menuitem', { name: /On-device AI/ }).click();
  await input(page).fill('Invoice 8812');
  await input(page).press('Enter');
  await button(page, 'Stop drafting').click();
  await expect(page.getByRole('log')).toContainText('Draft stopped');
  await expect(button(page, 'New thread')).toBeEnabled();
  await button(page, 'Use case search').click();
  await expect(input(page)).toHaveValue('Invoice 8812');
  await input(page).press('Enter');
  await expect(page.getByRole('log')).toContainText('11 days');
});

test('on-device drafts stream, stop and recover using case search', async ({ page }) => {
  await page.addInitScript(() => {
    // Deterministic browser contract. Never download a model during CI.
    Object.defineProperty(window, 'LanguageModel', {
      value: {
        availability: async () => 'available',
        create: async () => ({
          promptStreaming: (request: string, { signal }: { signal: AbortSignal }) =>
            new ReadableStream<string>({
              start(controller) {
                if (request.includes('fail this request')) {
                  controller.error(new Error('Model failure'));
                  return;
                }
                controller.enqueue('From the case file');
                if (request.includes('hold this request')) {
                  signal.addEventListener('abort', () => controller.error(signal.reason), {
                    once: true,
                  });
                  return;
                }
                controller.enqueue(' · invoice 8812 [1]');
                controller.close();
              },
            }),
          destroy: () => {},
        }),
      },
    });
  });
  await page.goto(chat);
  await button(page, 'Case search').click();
  await page.getByRole('menuitem', { name: /On-device AI/ }).click();
  const field = input(page);
  await field.fill('Invoice 8812');
  await field.press('Enter');
  const first = page.getByRole('article', { name: 'Exchange 1' });
  await expect(first).toContainText('From the case file · invoice 8812 [1]');
  await first.getByRole('button', { name: /View reference/ }).click();
  await expect(page.getByRole('dialog')).toContainText('11 days');
  await page.keyboard.press('Escape');
  await first.getByText(/sources provided/).click();
  await expect(first.getByRole('button', { name: /Inspect DE-1183/ })).toBeVisible();
  await field.fill('hold this request');
  await field.press('Enter');
  const second = page.getByRole('article', { name: 'Exchange 2' });
  await expect(second).toContainText('From the case file');
  await expect(button(page, 'New thread')).toBeDisabled();
  await button(page, 'Stop drafting').click();
  await expect(second).toContainText('Draft stopped');
  await field.fill('fail this request for invoice 8812');
  await field.press('Enter');
  const third = page.getByRole('article', { name: 'Exchange 3' });
  await expect(third).toContainText('On-device drafting failed');
  await third.getByRole('button', { name: 'Use case search' }).click();
  await expect(field).toHaveValue('fail this request for invoice 8812');
  await field.press('Enter');
  await expect(third).toContainText('11 days');
  await button(page, 'Return to original thread').click();
  await expect(third).toContainText('On-device drafting failed');
});
