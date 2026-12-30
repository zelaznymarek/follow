# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Hard rules

- Never exit the sandbox without my permission. Even if it's required to complete the task, ask first.
- Expo SDK 58 / RN 0.88 may postdate your training — check `https://docs.expo.dev/versions/v58.0.0/` (or `https://docs.expo.dev/llms.txt`) before using an Expo or RN API.
- Never run `npm run reset-project` — it moves/deletes `src/` and demo assets.
- Jest config (`package.json` → `jest`) has workarounds — keep them when editing: Reanimated's resolver + `jest-setup.ts` (`setUpTests()`), `.css` → `jest/style-mock.js`, and an explicit `^@/assets/` mapper because jest-expo's generated `@/*` mapper otherwise swallows asset paths.
- Tabs are platform-split: `src/components/app-tabs.tsx` (`expo-router/native-tabs`) and `app-tabs.web.tsx` (`expo-router/ui`). A new tab must be added to both.
- New components that render text children (like `ThemedText`) must be added to the `noReactNativeRawText` `skip` list in `biome.json`, otherwise lint flags every usage.
- `app.json` enables `experiments.typedRoutes` and `experiments.reactCompiler` — use typed `href`s, and don't add manual `useMemo`/`useCallback` for perf.

## Tooling

- Use Node 24 LTS (`.nvmrc`). Node 23 triggers EBADENGINE warnings from Expo 58 / RN 0.88.
- Locally, asdf sets the Node version via `.tool-versions` (nvm is not installed); keep it on the same major as `.nvmrc`.
- `npx tsc --noEmit` needs the gitignored, generated `expo-env.d.ts` and `.expo/types/` (CSS module + typed-route types). If tsc reports missing `*.css` modules or untyped route params, run `npx expo customize tsconfig.json` to generate them.
- Supabase CLI v3: target hosted with `--remote` (never `--linked`/`--project-ref`); run `db push --remote --dry-run` and get human approval before `--yes`; `npx supabase db dump` before any remote push.
- Supabase migrations: every new table enables RLS and grants explicitly (`authenticated`; `anon` only on purpose); every new function runs `revoke execute … from public` and then grants explicitly. `public` defaults no longer grant to anon/authenticated (`supabase/migrations/20261120211932_tighten_default_privileges.sql`), but Postgres still gives `PUBLIC` execute on new functions.
- Biome handles both formatting and linting (`biome.json`); ESLint / `expo lint` is not used. `npm run lint` does not check formatting; CI runs `npx biome ci .`.
- Tests: Jest (`jest-expo` preset) + React Native Testing Library 14 (`render` is async — `await` it). Tests go in root `__tests__/` named `*-test.tsx`, never in `src/app/` (every file there is a route). Run `npm test`, or one file with `npx jest <pattern>`.
- After changing a migration: `npx supabase db reset` (wipes the local database), then `sh scripts/gen-types.sh`, and commit `src/lib/database.types.ts` with the migration. Types come from the local stack; CI fails when they do not match (`--check`).
- PRs to `main` need the CI jobs `checks` and `database` (`.github/workflows/ci.yml`); nobody can bypass them. Keep those job names: the ruleset (`.github/rulesets/main.json`) refers to them.
- A Stop hook runs the whole Jest suite when code changed (`.claude/hooks/end-of-turn-tests.sh`). Claude Code runs hooks outside its sandbox, so the script gives Jest a macOS sandbox of its own (no network, no secrets, no writes to the project); keep it. The hook does not replace `/verify` or CI.
- Don't add npm scripts casually: `package.json` `scripts` are part of the EAS runtime fingerprint, so any change there needs a new build before OTA updates reach installed apps.

## Code conventions

- Platform-specific code uses `.web.tsx` / `.web.ts` suffixes or `Platform.select`. `web.output` is `"server"`, so the first web render must match the server output: get the color scheme from `@/hooks/use-color-scheme` (never `useColorScheme` from `react-native`), and gate any other client-only value (e.g. `window`) behind a `hasHydrated` flag set in `useEffect`, as `src/hooks/use-color-scheme.web.ts` does.
- File names are kebab-case; components use named exports, route files use default exports.
- Style with `StyleSheet.create` plus tokens from `@/constants/theme`: `Colors` (incl. `primary` / `onPrimary`), `Spacing`, `Radius`, `Opacity`, `Fonts`. No colour, radius or opacity literals in views — `__tests__/design-tokens-test.ts` fails on them.
- Before creating a component, check `src/components/`: `Button` (`variant` `primary` / `secondary`), `Card`, `TextField`, `ThemedText`, `ThemedView`.
- Show every state of a new or changed view on `/kitchen-sink` (`src/app/kitchen-sink.tsx`, dev only) and check it there.

## Product context

Product and planning docs live in `context/` (10xDevs workflow): `context/foundation/prd.md` (grocery list sorted by store zones; offline read/marking required) and `context/foundation/tech-stack.md` (Supabase backend planned, not yet added; TestFlight target). Per-change work goes in `context/changes/<change-id>/`.

## Git

Work on a feature branch off `main` and open a PR per change. Commit messages are free-form (no Conventional Commits prefixes).

## UI
- Tokens: src/styles/global.css (:root, .dark, @theme inline). New color = new token, never a literal.
- Components: src/components/ui. Check this directory before you add a new component; add missing ones to the shadcn registry.

<!-- BEGIN @przeprogramowani/10x-cli -->

## Zestaw narzędzi AI 10xDevs — moduł 5, lekcja 5 (agenci asynchroniczni i zdalni)

Deleguj ograniczoną, zaplanowaną zmianę i wróć, aby ją przejrzeć. Kontrola nie znika; przenosi się do kontraktu zadania, konfiguracji sandboxa i końcowego przeglądu.

```
/10x-plan -> /goal + /10x-goal-implement (interactive or claude -p) -> review the commits and the manual checklist
```

### Router zadań — od czego zacząć

| Umiejętność | Użyj jej, gdy |
| --- | --- |
| `/10x-goal-implement <change-id>` | Zatwierdzony `context/changes/<id>/plan.md` powinien zostać wykonany bez nadzoru. Połącz go z `/goal <condition>`; zapisuje commit po każdej zielonej fazie i kończy się oczekującymi ręcznymi kontrolami. |
| `/10x-implement` | Chcesz samodzielnie kierować każdą fazą. |

### Twarde zasady

- **Deleguj wyłącznie zaplanowaną pracę.** Brak zatwierdzonego `plan.md` oznacza brak działania bez nadzoru.
- **Ogranicz każde uruchomienie.** Warunek `/goal` określa stan końcowy i limit tur.
- **Zielone uruchomienie nie oznacza ukończonej zmiany.** Przejrzyj commity i wykonaj ręczną checklistę przed mergowaniem.
- **Przyznaj sandboxowi tylko te sekrety i dostęp do sieci, których zadanie potrzebuje.**
- **Monitoruj równoległe i zdalne uruchomienia w jednym miejscu.** Uruchamiaj każdą sesję bez nadzoru w osobnym obszarze roboczym herdr, aby widzieć, którzy agenci pracują, są zablokowani lub skończyli, oraz interweniować z przeglądarki (konfiguracja w M2L6 Deep Dive).

<!-- END @przeprogramowani/10x-cli -->
