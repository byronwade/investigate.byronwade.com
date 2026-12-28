# Testing Strategy

## Pyramid

1. **Unit** — pure functions, schemas, transforms (Vitest node env)
2. **Component** — user-visible behavior (Vitest jsdom + Testing Library + user-event)
3. **Integration** — shared composition / form behavior
4. **E2E** — Playwright smoke, regression, mobile, a11y
5. **Manual** — exploratory accessibility and UX review

## Network mocking

Prefer MSW when HTTP mocking is required. Avoid fragile global `fetch` stubs.

## Coverage

Vitest applies the following thresholds across the modules selected in `vitest.config.ts`.

- Statements/lines/functions: 80%
- Branches: 75%

The coverage report measures shared logic, hooks, selected UI controls and the feedback form. It does not represent coverage of the entire console. Console page tests and the browser suite exercise the composed workspaces.

Use the Node version pinned in `.nvmrc` for local CI parity. The test environment uses jsdom 29 because jsdom 30 requires a newer Node patch. Run `pnpm knip:full` to include unused exports and types, and `pnpm audit` to include development dependencies.

## Accessibility

`@axe-core/playwright` fails on serious/critical violations. Automated checks do not replace manual testing.

## Worker and browser checks

Use `pnpm verify` to build the current Worker once and run smoke and axe against that artifact. Use `pnpm verify main` to include Chromium and mobile scenarios or `pnpm verify all` for every project and full Knip. Each suite starts Playwright once. Set `E2E_PORT` to a free port if needed. For further projects on that same build, set `E2E_PREBUILT=1`. Standalone runs build automatically when there is no local server.

- Test new selections without colored left borders. Check both the computed border and any inset shadows.
- Exercise keyboard navigation on WebKit as well as Chromium. The New menu must leave focus in the destination after its closing animation. Escape returns focus to the trigger. Selecting the current page in the command palette or More should also return focus to the trigger. Essential links participate in the tab order even when the browser would otherwise skip anchors.
- Check desktop and compact controls with storage blocked and reduced motion enabled. Change the theme and navigate between product and archive.
- Interrupt the command palette, New menu and mobile navigation downloads. The current filter must survive dismissal, focus must return to the trigger and direct links must reach the intended pages while the download remains blocked.
- An intentionally failed server request must leave the form draft or last successful status readable. Retry against the real local server function.

## E2E projects

| Project | When |
| --- | --- |
| smoke | Every verify / PR |
| chromium / mobile | PR broader / main |
| a11y | Every verify / PR |
| firefox / webkit | Scheduled / manual full |
