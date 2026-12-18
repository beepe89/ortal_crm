# WO-012 — Two themes: `claude` and `not_claude`

- **Reference**: `docs/design/themes.md` (token table and structural rules), `docs/design/screens/nc-*.png` and `nc-*.dc.html` (the `not_claude` screens), `docs/design/screens/*.png` (the `claude` screens, unchanged).
- **Branch**: `feat/wo-012-themes` from `main`. Rules of `docs/wo/README.md` apply.

## Goal

Every user can switch between the current theme (`claude`, default) and the neo-brutalist `not_claude` theme. Both stay maintained: a page that works in one works in the other, with no page-specific theme code.

## Deliverables

### 1. Tokenise everything

- Add the *new* tokens of `themes.md` to `docs/design/tokens.css` with their `claude` values.
- Replace every hard-coded colour, radius, shadow and font in `docs/design/tokens.css` component rules, `app/globals.css` and every `.tsx` file by a token (today about 60 values in `tokens.css` and 34 hex colours in six `.tsx` files: activity, finance, signals, dashboard). Inline styles computed in code (score ring, bars, availability cells, chart bars) read CSS variables or toggle classes; they never embed a colour.
- Add a test (`tests/no-raw-styles.test.ts`) that fails when a `.tsx` file or a component rule outside the `:root` / theme blocks contains a hex colour, `rgb(`, a pixel `border-radius` other than through a variable, or a `font-family` literal. Keep an explicit allow-list for justified exceptions, each with a comment.
- The `claude` theme must look exactly as before: compare the screenshots of every page before and after this step.

### 2. The `not_claude` theme

- `docs/design/themes/not_claude.css`, imported after `tokens.css`, scoped to `[data-theme='not_claude']`: the variable overrides of `themes.md` and its ten structural rules.
- Components whose markup must differ (sidebar numbering and `//` section labels, score square instead of ring, segmented progress bars) render both forms and let CSS show the right one (`[data-theme] .only-claude` / `.only-not-claude`), or read the theme from a React context provided by the layout. No duplicated pages.
- Fonts: load Archivo (weights 400–900, `wdth` axis) and JetBrains Mono (400, 600, 800) with `next/font/google` next to Geist and Geist Mono; expose them as variables used by `--font-ui`, `--font-num`, `--font-mono`.

### 3. Choosing the theme

- `enum Theme { CLAUDE NOT_CLAUDE }` and `User.theme Theme?` (migration `3_YYYYMMDD_user_theme`); `null` means "app default".
- App default from `APP_DEFAULT_THEME` (`claude` if missing), added to `.env.example` and `docker-compose.yml`.
- The root layout reads the signed-in user's theme on the server and sets `<html data-theme>`; signed-out pages (login) use a `theme` cookie, else the default. No flash on load.
- A switch in the sidebar user card: "Thème : Claude / not_claude", saved on the user and in the cookie, effective immediately. ADMIN sees the app default on `/admin` and can change it.

### 4. Screenshots

`scripts/screenshots.ts` takes `THEME=claude|not_claude|both`; with `both` it captures every page twice (`screenshots/<page>.png`, `screenshots/nc-<page>.png`).

## Acceptance criteria

- [ ] With `claude`, every page is pixel-close to its capture before this WO (side-by-side in the PR).
- [ ] With `not_claude`, dashboard, activity, activity admin, finance, signals, opportunity, consultant profile and CV import match `screens/nc-*.png`; every other page follows the structural rules (captures of all pages in the PR).
- [ ] `tests/no-raw-styles.test.ts` passes.
- [ ] Switching theme in the sidebar changes the whole app at once, persists across sessions and devices, and the login page follows the cookie.
- [ ] No text below 4.5:1 contrast in either theme: run `@axe-core/playwright` with the `color-contrast` rule on every captured page, both themes, and fail the script on a violation.

## Out of scope

More themes, a theme editor, dark mode of the `claude` theme.
