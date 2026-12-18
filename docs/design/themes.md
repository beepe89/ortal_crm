# Themes

The app has two themes. Both are kept and maintained; neither replaces the other.

| Theme id | Name in the UI | Character | Reference screens |
| --- | --- | --- | --- |
| `claude` | Claude | Soft and polished: dark navy sidebar, light surfaces, indigo accent, Geist, rounded corners, soft shadows | `screens/<screen>.*` |
| `not_claude` | not_claude | Neo-brutalist: black, paper grey, acid lime and electric blue; square corners, 2 px black borders, hard offset shadows; Archivo extended capitals for titles, JetBrains Mono for every number and label | `screens/nc-<screen>.*` |

`claude` is the default. The canvas holding both is [Ortal CRM — UX](https://claude.ai/artifact/5J2SX1MTxzVTz4hK78y9hZ), one page per theme. Some `nc-*.png` captures predate small fixes (stepper and button text colour, mini-calendar colours, skill bars); the `.dc.html` sources are authoritative.

## How a theme is applied

- `<html data-theme="claude|not_claude">`, set on the server from the user's preference so the page never flashes the wrong theme.
- `docs/design/tokens.css` keeps the `claude` values on `:root`. `docs/design/themes/not_claude.css` overrides variables under `[data-theme='not_claude']` and adds the few structural rules listed below. No page or component may hold a raw colour, radius, shadow or font: everything goes through a variable, so a theme never needs to touch a page.

## Token values

Tokens that do not exist yet are marked *new*; add them to `tokens.css` with the `claude` value, then use them in place of the hard-coded values listed in WO-007.

| Token | `claude` | `not_claude` |
| --- | --- | --- |
| `--bg` | `#F4F5FA` | `#EDEDEA` |
| `--surface` | `#FFFFFF` | `#FFFFFF` |
| `--surface-muted` | `#FAFBFD` | `#EDEDEA` |
| `--surface-accent` | `#F7F8FF` | `#FFFFFF` |
| `--border` | `#E2E5EE` | `#0A0A0A` |
| `--border-soft` | `#EEF0F6` | `#0A0A0A` |
| `--border-w` *new* | `1px` | `2px` |
| `--border-soft-w` *new* | `1px` | `1.5px` |
| `--ink` | `#0D1222` | `#0A0A0A` |
| `--ink-2` | `#3B4256` | `#2A2A2A` |
| `--muted` | `#5B6478` | `#4A4A4A` |
| `--muted-tinted` | `#646C82` | `#4A4A4A` |
| `--on-dark` *new* | `#FFFFFF` | `#FFFFFF` |
| `--on-dark-muted` *new* | `#B9C0D6` | `#BDBDBD` |
| `--link` *new* | `#3A49E6` | `#0A0A0A` (underlined) |
| `--link-hover` *new* | `#2733B8` | `#2B4BFF` |
| `--nav-bg` | `#0B0F1E` | `#0A0A0A` |
| `--nav-ink` | `#C3C9DA` | `#E6E6E6` |
| `--nav-muted` | `#8E96AE` | `#9A9A9A` |
| `--nav-active-bg` | gradient `#232B55 → #1B2247` | `#D7FF1F` |
| `--nav-active-ink` *new* | `#FFFFFF` | `#0A0A0A` |
| `--accent` | `#4351F2` | `#0A0A0A` |
| `--accent-ink` | `#2F3CCB` | `#0A0A0A` |
| `--accent-soft` | `#EEF0FF` | `#D7FF1F` |
| `--highlight` *new* | `#4351F2` | `#D7FF1F` (always under black text) |
| `--electric` *new* | `#5868FF` | `#2B4BFF` |
| `--primary-bg` *new* | `linear-gradient(180deg, #5868FF, #4351F2)` | `#D7FF1F` |
| `--primary-ink` *new* | `#FFFFFF` | `#0A0A0A` |
| `--progress-fill` *new* | `linear-gradient(90deg, #5868FF, #3FD0E0)` | `#0A0A0A` |
| `--neutral-bg` / `--neutral-ink` | `#EEF0F5` / `#4A5168` | `#FFFFFF` / `#0A0A0A` |
| `--violet-bg` / `--violet-ink` (submitted) | `#EEEBFF` / `#4B2FC2` | `#2B4BFF` / `#FFFFFF` |
| `--success-bg` / `--success-ink` | `#E3F7EE` / `#0F6B41` | `#D7FF1F` / `#0A0A0A` |
| `--warning-bg` / `--warning-ink` | `#FFF4E3` / `#8A4B00` | `#FFB020` / `#0A0A0A` |
| `--danger-bg` / `--danger-ink` | `#FDECEC` / `#A51E1E` | `#FF3D2E` / `#0A0A0A` |
| `--info-bg` / `--info-ink` | `#E6FAFB` / `#0B6A74` | `#C9D3FF` / `#0A0A0A` |
| `--weekend-bg` | `#F6F7FA` | `#D6D6D2` (header) and diagonal hatching `#D0D0D0` on white (cells) |
| `--holiday-bg` / `--holiday-ink` | `#FFF6E8` / `#8A4B00` | `#FFB020` / `#0A0A0A` |
| `--evidence-bg` / `--evidence-ink` | `#FFF6D6` / `#5C4300` | `#D7FF1F` / `#0A0A0A` |
| Activity rows billable (fill ½ / full / ink) *new* | `#E8EBFF` / same / `#2F3CCB` | `#D7FF1F` / `#0A0A0A` / `#D7FF1F` on full, `#0A0A0A` on ½ |
| Activity rows internal | `#E3F8FA` / same / `#0B6A74` | `#C9D3FF` / `#2B4BFF` / `#FFFFFF` on full |
| Activity rows absence | `#F1EEF9` / same / `#5A4A86` | `#DADADA` / `#5A5A5A` / `#FFFFFF` on full |
| `--r-card`, `--r-card-lg`, `--r-control`, `--r-cell`, `--r-pill` | 16, 18, 10, 7, 999 px | `0` (all) |
| `--shadow-card` | `0 1px 2px rgba(13,18,34,.04)` | `6px 6px 0 #0A0A0A` |
| `--shadow-raised` | `0 12px 32px rgba(13,18,34,.07)` | `8px 8px 0 #0A0A0A` |
| `--shadow-dark-card` | `0 8px 24px rgba(13,18,34,.18)` | `6px 6px 0 #D7FF1F` |
| `--shadow-primary` | inset highlight + soft indigo glow | `4px 4px 0 #0A0A0A` |
| `--font-ui` *new* | Geist | Archivo |
| `--font-num` *new* | Geist (tabular figures) | JetBrains Mono |
| `--font-mono` *new* | Geist Mono | JetBrains Mono |
| `--display-weight` *new* | `600` | `900` |
| `--display-stretch` *new* | `100%` | `125%` |
| `--display-case` *new* | `none` | `uppercase` |
| `--h1-size` *new* | `28px` | `48px` (56px on dashboard and activity) |

## Structural rules of `not_claude`

These cannot be expressed as a colour swap; put them in `themes/not_claude.css` under `[data-theme='not_claude']`.

1. **Titles**: `h1`, `h2`, `h3`, card titles and buttons use `--font-ui` at `--display-weight`, `font-stretch: var(--display-stretch)`, `text-transform: var(--display-case)`, letter-spacing about −0.03em; `h1` line-height 0.95.
2. **Numbers and labels**: every `.num`, KPI value, table number, chip and small caption uses `--font-num`; KPI values 36–48 px, weight 800.
3. **Buttons**: square, `var(--border-w) solid var(--border)`, hard shadow; on hover `transform: translate(-2px, -2px)` with a larger shadow; primary = lime with black text; secondary = white.
4. **Chips**: square, 2 px black border, `--font-num` 10–11 px, uppercase, weight 800.
5. **Cards**: square, 2 px black border, hard shadow; KPI cards may be lime, black (lime number, lime shadow) or electric blue (white text).
6. **Tables**: 1.5 px black row lines, mono uppercase header on paper grey.
7. **Sidebar**: items numbered `01`…`09` in mono, section labels as `// COMMERCIAL`, active item a full-width lime block with black text, wordmark "ORTAL" in lime extended black weight.
8. **Progress and scores**: progress bars become segmented blocks (one square per unit, black filled, white empty); the signal score is a square block (lime ≥ 80, white below) instead of a ring.
9. **Contrast**: lime and red are only ever backgrounds under black text, never text colours on white. Electric blue carries white text.
10. **Motion**: only the button hover offset; nothing else animates. Respect `prefers-reduced-motion`.

## Fonts

Load both themes' fonts with `next/font/google` (`Geist`, `Geist_Mono`, `Archivo` with axes `wdth` and weights 400–900, `JetBrains_Mono` 400/600/800) and expose them as CSS variables; the theme picks them through `--font-ui`, `--font-num`, `--font-mono`.
