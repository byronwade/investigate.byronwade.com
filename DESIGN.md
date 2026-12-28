# DESIGN.md

Authoritative design system for Investigate.

**Every AI agent and contributor must read this file before creating or modifying user-facing UI.**

Tokens live in `src/styles/tokens.css`. Prefer CSS variables over hardcoded Tailwind color/spacing values.

## Product design principles

Use [How Thorbis looks](https://design.thorbis.com/) as a reference for the working app. Keep the page title, the next action and the current record prominent. Give the workspace one continuous surface and reserve framing for selected details, fields, diagrams and media. Use a single strong action in each group and sentence case for labels.

## Visual hierarchy

- Inter Regular for reading and controls, Inter Medium for headings and selected items.
- Geist Mono for case numbers, timestamps and code. Align figures using tabular numbers.
- Use `--font-display` for public display type. Keep reading lines near 65 characters.
- Use a 32px title on spacious workspaces, 24–28px for compact titles, 16px for sections and 13–14px for operational rows. Keep chrome secondary.
- Variable fonts live beside their OFL licenses in `src/styles/fonts`. Preload the shared Inter face. Geist sans is reserved for Paper.

## Spacing system

4px base scale via tokens: `--space-1` … `--space-24`.

Common patterns:

- Section vertical padding: `--space-12` / `--space-16`
- Stack gaps: `--space-3` / `--space-4`
- Inline control gaps: `--space-2` / `--space-3`

## Typography scale

| Token | Size | Use |
| --- | --- | --- |
| `--text-xs` | 12px | Labels, meta |
| `--text-sm` | 14px | Secondary UI |
| `--text-base` | 16px | Body |
| `--text-lg` | 18px | Lead paragraphs |
| `--text-xl`–`--text-5xl` | 20–48px | Headings |

Line heights: tight for display, normal for UI, relaxed for long reading.

## Color and meaning

The public pages, console and Radix portals share the same OKLCH values and shadcn aliases in `src/styles/tokens.css`.

| Tokens | Use |
| --- | --- |
| `--canvas`, `--panel`, `--well` | App background, work surface, inset controls |
| `--ink`, `--body`, `--marker` | Headings and primary actions, reading copy, supporting text |
| `--hairline`, `--rim` | Separators and interactive outlines |
| `--tint`, `--selected` | Hover and selected backgrounds |
| `--pointer`, `--pin` | Focus, live state, current navigation and selected map point |
| `--color-danger`, `--color-warning`, `--color-success` | Status with text or an accessible label |

Use ink on panel for text and panel on ink for primary actions. Use a single electric-blue marker for selection. Keep large surfaces neutral and flat.

**Never use a colored left border.** This includes inset shadows, pseudo-elements and narrow stripes along an edge. Use a neutral selected background, medium text or an icon to identify the current item. Maintain full focus outlines for keyboard users.

## Light and dark theme rules

- `public/theme-boot.js` sets `html[data-theme]` before the first paint. The system preference applies until the user chooses a theme.
- `useTheme` keeps the header, desktop console and compact sheet synchronized. A session with blocked storage can still change theme until the next full reload.
- Use `data-tone="dark"` for the illustrative map and other deliberately dark stages. Both system themes must work in the surrounding app.
- Keep `[data-surface='paper']` isolated from the working console theme.

## Border radius

- `--radius-sm` controls
- `--radius-md` buttons/inputs
- `--radius-lg` surfaces
- Avoid pill-everywhere patterns

## Elevation and shadows

Separate app surfaces with subtle changes in tone and spacing. Reserve `--commit-shadow` for primary controls and `--overlay-shadow` for floating surfaces. Reserve pills for filters and circles for icon controls.

## Layout width conventions

- Content: `--width-content` (72rem) via `.container-content`
- Narrow reading/forms: `--width-narrow` via `.container-narrow`
- Header height: `--header-height`

## Responsive breakpoints

Mobile-first. Practical Tailwind breakpoints:

- `sm`: 640px
- `md`: 768px
- `lg`: 1024px
- `xl`: 1280px

Primary nav may collapse on small screens; ensure equivalent access exists.

## Mobile-first behavior

- Stack before splitting columns
- Touch targets ≥ 44px where practical (`h-11` buttons)
- Avoid horizontal overflow

## Navigation conventions

- Landmark `<nav aria-label="Primary">`
- Active route indication via router `active` class styling
- Skip link to `#main-content`
- Focus main content on route change

## Form layout rules

- Label above control
- One primary submit action
- Group related fields with spacing, not heavy cards inside cards
- Use `noValidate` only when custom accessible validation is provided

## Validation and error presentation

- Inline errors adjacent to fields
- `aria-invalid` + `aria-describedby` linking to error text
- `role="alert"` for errors; `role="status"` for success
- Never rely on color alone

## State patterns

| State | Guidance |
| --- | --- |
| Loading | Calm text or pending route component; `aria-live` |
| Empty | Explain next action |
| Success | Short confirmation in status region |
| Warning | Use warning tokens |
| Error | Specific, recoverable messaging |

## Tables and density

- Prefer readable density over cramped grids
- Sticky header optional for long tables
- Align numeric columns consistently when tables are introduced

## Overlay conventions

- Modal/sheet: focus trap, Esc to close, restore focus
- Popover/menu: keyboard arrow support via accessible primitives when added
- Tooltip: supplemental only — never required information
- Default: no cards in heroes; surfaces only when they aid interaction

## Animation and motion

- Use `--duration-*` and `--ease-standard`
- Use motion for interaction feedback and changes in state
- No decorative perpetual animation

## Reduced motion

- Tokens collapse durations under `prefers-reduced-motion`
- Utility animations disabled in CSS

## Keyboard accessibility

- All interactive controls focusable
- Logical tab order
- No keyboard traps outside modals

## Focus-visible styling

Global `:focus-visible` uses `--color-focus-ring`. Do not remove outlines without an equivalent.

## Contrast

Aim for WCAG 2.2 AA for text and interactive contrast. Prefer semantic tokens already tuned for light/dark.

## Icon usage

- Prefer sparse icons with text labels
- Decorative icons: `aria-hidden="true"`
- Do not use emoji as UI icons

## Image usage

- Meaningful images need descriptive `alt`
- Decorative images: empty `alt`
- Prefer modern formats; size appropriately

## Content tone

- Direct, professional, concise
- Avoid hype and fake product copy
- Prefer concrete guidance

## Component reuse

- Check `src/components/ui` and `src/features` before creating new UI
- Extend primitives instead of cloning
- Keep features owning feature-specific UI

## Hardcoding prohibition

Do not hardcode colors, radii, or shadows when a token exists.
If a new value is needed, add a token and document it here.

## Investigation Console

- `ConsoleShell` provides the shared classification strip, top bar, sidebar, main landmark, optional inspector and compact destinations. `AgencyShell` and `CaseShell` supply context. Only case routes show case tabs.
- `src/features/console/styles/console.css` maps the shared tokens to console names on `[data-surface='console']`. The sidebar is 13.5rem at `lg`. At `xl` the overview gains a 19rem inspector in the server response. Below that width the same information appears inline.
- Keep the work area scrollable and keep the skip link pointed at `#console-main`. Route navigation moves focus after resolution. Leave first-load focus alone.
- Below `lg` use a compact title and primary bottom tabs with safe-area padding. More opens the full destination sheet. Keep a semantic heading when the mobile bar carries the visible title.
- Use `PageHeader`, `SectionHeader`, `FilterBar`, `DetailPanel` and `console-list` rows. Place details below the current row on compact screens. Tables and boards may pan within the page when they provide keyboard access.
- Use direct Phosphor imports. Preload commands and creation menus on intent. Support Ctrl/Cmd K, Enter, arrow keys, Escape and focus return. Keep native links usable before hydration. JavaScript actions use `ActionButton` or its `Button` wrapper.
- Use 120ms or 180ms transitions for focus, color and press feedback. Honor reduced motion. Avoid moving a target on hover.
- Keep the 40 original Paper files and registry intact at `/console/reference` and `/console/reference/$slug`. The viewer hides one-sided accent borders while retaining the original spacing and timeline markers.
- [Case chat](docs/architecture/case-chat.md) uses one 44rem reading column. Align the composer to the transcript and keep actions beside the object they affect. Reserve the filled button for Send and Stop. Use the same console actions, focus rings, menus and dialog controls for thread and source actions.
- Keep questions right aligned and answers on the open canvas. Use Geist Mono for source identifiers. Keep source text readable in place and expose the underlying record on demand. Show version navigation only for questions with saved alternatives.
- Enable JavaScript-dependent actions when their handlers are ready. Direct links remain usable in the server-rendered console.

### Dark mode console tokens & Conversational Harness (`/workspace`)

- The console and workspace share the semantic tokens in [the theme palette](src/styles/tokens.css). The [console stylesheet](src/features/console/styles/console.css) maps the `--console-*` aliases to that palette. The Paper archive retains its original light theme.
- Conversational AI Harness & Dynamic Artifact Runtime (`src/features/workspace/`, served at `/workspace` on web in honest Browser Preview mode and directly via `desktop.html` in Tauri v2):
  - Default sidebar strictly includes New chat, Search (`⌘K`), Activity, Cases, Subjects (case-scoped), Evidence, Sources, Library, Workspaces, Recent conversations, Connections, and Settings — no permanent nav items for specialized forensic tools.
  - Persistent tabbed right-hand `ArtifactRuntime` opens contextual `OCR Inspector`, `Photo Lab` (non-destructive sliders, redaction boxes, undo/redo), `Custody & Integrity`, `Media Probe`, `Search Results`, and `ExternalResearch` (`treg` OSINT lookups tagged `reported` with cost/provider/call ID provenance) panes with persistent annotations and fullscreen toggle.
  - `role="tablist"` contains only `<button role="tab">` elements; the close button lives beside annotations/fullscreen in the artifact toolbar for strict ARIA compliance.

## Extending the design system

1. Define shared tokens in `src/styles/tokens.css` and map console aliases in `src/features/console/styles/console.css`
2. Document the change in this file
3. Prefer semantic tokens over new brand steps when possible
4. Add a visual example in the starter UI if the pattern is shared

## UI review checklist

- [ ] Read this file before implementation
- [ ] Brand/product name hierarchy correct
- [ ] Tokens used instead of one-offs
- [ ] Light and dark verified
- [ ] Spacing matches scale
- [ ] Focus-visible and keyboard paths verified
- [ ] Forms have labels and accessible errors
- [ ] Reduced motion respected
- [ ] No unnecessary cards/pills/glow
- [ ] Mobile layout works without horizontal scroll
