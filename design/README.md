# Design tokens

One set of colours and fonts for everything Better Words draws: the panel,
the toolbar popup, the double-click button, the credits page and the
website, which is kept in its own project. `tokens.mjs` is the source; `npm run tokens` writes it into each of
them, and `tests/tokens.test.mjs` checks they're current and that every text
pairing passes.

## Ramps

`ramps.json` holds two eleven-step ramps, `50` to `950`, matched step for
step on CIE L* (built from `ramps.config.json` with the brand-tokens skill's
`build_ramps.py`):

| Step | 50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900 | 950 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| L* | 97 | 93.5 | 87 | 77 | 64 | 49.6 | 41.9 | 34.3 | 26 | 19 | 13 |
| blue | `#f5f6fa` | `#e7ecf7` | `#cddaf4` | `#a3bff3` | `#6d9af3` | **`#2b6ef2`** | `#1758e1` | **`#1747b8`** | `#193a7f` | `#172d58` | `#14223b` |
| neutral | `#f3f7fc` | `#e9edf2` | `#d7dae0` | `#bcbec4` | `#999ba1` | `#73767b` | `#606368` | `#4e5155` | `#3b3e42` | `#2c2e33` | `#1f2125` |

The brand colours are the icon's gradient: `#2b6ef2` is blue/500 and
`#1747b8` is blue/700, exactly (both pinned). The neutral ramp shares the
blue's hue at low vividness, so greys sit with the brand rather than
against it.

## Roles

| Token | Light | Dark |
| --- | --- | --- |
| `bg` (page) | white | neutral/950 |
| `surface` (panel, card) | white | neutral/900 |
| `chip`, `chip-hover` | neutral/100, 200 | neutral/800, 700 |
| `fg` | neutral/950 | neutral/50 |
| `muted` | neutral/600 | neutral/300 |
| `border` | neutral/200 | neutral/800 |
| `accent`, `-hover`, `-active` | blue/500 ★, 600, 700 ★ | blue/500 ★, 600, 700 ★ |
| `accent-fg` | white | white |
| `link`, `focus` | blue/500 ★ | blue/400 |
| `tint` | blue/100 | blue/950 |

★ a brand colour. The accent (the focused suggestion, the one filled
button) is the brand blue in both modes, white on it at 4.55:1; hover and
pressed step darker, to the icon's deep blue.

## Where the rules couldn't be followed

| Severity | Pair | Measured | Why |
| --- | --- | --- | --- |
| — | dark `link` / `focus` | blue/400 on the surface, 4.90:1 (APCA Lc 44) | The brand step fails as text on dark (blue/500: 2.99:1), so links take the nearest step that passes. A darker link hover would fail, so links don't step darker. |
| — | dark `chip-hover` | neutral/700, lighter than the chip | Hover steps darker everywhere else, but on dark the next darker step (neutral/900) is the panel itself: the hover would vanish. |
| MEDIUM | `border` on the page | 1.40:1 (light), 1.26–1.50:1 (dark) | Borders are dividers, not the only edge of anything you click: every control also has a fill or text that passes. |
| MEDIUM | `chip` fill on the surface | 1.26:1 (dark) | The chip's text (13.7:1 light, 10.0:1 dark) carries it; focus adds the 2px accent ring and fill. |

No status colours (red, green, gold): Better Words has no errors or
successes to colour. The website's own green tick marks and tip heart are
decoration and stay in the website's own stylesheet.

## Type

System fonts only (`--bw-font`, `--bw-mono`): nothing is downloaded, in
the extension or on the website.
