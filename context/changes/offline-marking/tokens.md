# Design tokens — offline-marking

Raw values behind the mark colours in `src/constants/theme.ts`. Bought is Radix Green, unavailable is Radix
Red (Radix Colors 3.0.0). The other tokens are in `context/archive/2026-11-22-my-lists-ui/tokens.md`.

Sources:

- https://unpkg.com/@radix-ui/colors@3.0.0/green.css
- https://unpkg.com/@radix-ui/colors@3.0.0/green-dark.css
- https://unpkg.com/@radix-ui/colors@3.0.0/red.css
- https://unpkg.com/@radix-ui/colors@3.0.0/red-dark.css

## Colours

| Role (`Colors.*`)       | Light     | Radix step (light) | Dark      | Radix step (dark) |
| ----------------------- | --------- | ------------------ | --------- | ----------------- |
| `bought`                | `#193b2d` | green-12 (¹)       | `#3dd68c` | green-11 (dark)   |
| `boughtBackground`      | `#e6f6eb` | green-3            | `#132d21` | green-3 (dark)    |
| `unavailableBackground` | `#feebec` | red-3              | `#3b1219` | red-3 (dark)      |

Unavailable text uses the existing `error`.

(¹) The plan asked for step 11, `#218358`. On `#e6f6eb` it reaches only 4.21, so light mode uses step 12.

### Contrast (WCAG 2 ratio, computed; at least 4.5 wanted)

| Text                                   | On `boughtBackground` | On `unavailableBackground` | On `background` |
| -------------------------------------- | --------------------- | -------------------------- | --------------- |
| Light `text` (name) `#000000`          | 18.74                 | 18.30                      | 21.00           |
| Light `textSecondary` (zone) `#60646C` | 5.30                  | 5.17                       | 5.93            |
| Light `bought` `#193b2d`               | 10.99                 | 10.73                      | 12.31           |
| Light `error` `#CE2C31`                | 4.65                  | 4.54                       | 5.21            |
| Light green-11 `#218358`, rejected     | 4.21                  | 4.11                       | 4.71            |
| Dark `text` (name) `#ffffff`           | 14.73                 | 16.32                      | 21.00           |
| Dark `textSecondary` (zone) `#B0B4BA`  | 7.07                  | 7.83                       | 10.08           |
| Dark `bought` `#3dd68c`                | 7.85                  | 8.70                       | 11.19           |
| Dark `error` `#FF6369`                 | 5.08                  | 5.62                       | 7.24            |

Ratios are rounded down. `error` also colours a row's error message, which can stand on either background.
The name of a swipe's result, uncovered beside the row, stands on `background`.
