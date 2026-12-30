# First deployment — Android via EAS + Supabase project

> **Status (2026-11-18): Phases 1–3 EXECUTED (roadmap F-01 `first-android-deploy`)** — see [Executed](#executed) below. Phase 4 waits for Google Play verification and is tracked as roadmap F-02 `play-internal-testing`.

## Context

`context/foundation/infrastructure.md` (2026-11-14) chose **EAS** for build/sign/submit/OTA and keeps **Supabase** as the backend. The user scoped this first deployment to **Android + Supabase** (iOS later). The application identifier is **`dev.zelazny.follow`**, which is permanent once uploaded to Play. The user has **no accounts yet** (Expo, Google Play, Supabase), so the plan front-loads the human gates.

**Intended outcome:**

1. The current starter app installs on an Android phone from an EAS preview APK.
2. OTA updates are wired.
3. A Supabase project exists in Frankfurt, linked to the repo via `supabase/`, with its URL and key stored in EAS env.
4. Once Google Play verification clears, a production `.aab` reaches the **Play internal testing** track via `eas submit`.

Out of scope:

- the Supabase schema and supabase-js client code (they belong to the first data feature),
- iOS,
- CI wiring,
- a keep-alive cron (nothing to lose while the DB is empty; add it with the first data feature, per the risk register).

Current state, verified:

- `app.json` has no `android.package`.
- There is no `eas.json`, no `expo-updates` and no `supabase/`.
- eas-cli and the supabase CLI are not installed.
- Active Node is **v23.6.0**, while `.nvmrc` says 24.
- The `gh` token is invalid.
- `.gitignore` already covers `*.jks`, `*.key`, `.env*.local`.

## Phase 0 — Human gates (user, start today; Play verification can take days)

1. Create an **Expo** account at expo.dev.
2. Create a **Google Play Console** developer account: $25, personal, with identity and Android-device verification. This is the critical path.
3. Create a **Supabase** account and a project named `follow` in region **Frankfurt (eu-central-1)**, set explicitly rather than the generic "Europe". Save the DB password in a password manager.
4. Run `nvm use` (Node 24, per `.nvmrc`).
5. In the terminal:
   - `! npm install --global eas-cli`
   - `! eas login`
   - `! npx supabase login`

   These are interactive and touch credentials, so the user runs them, not the agent.

## Phase 1 — Repo configuration (agent)

Work on a new branch `chore/first-android-deploy` off `main`, carrying over the uncommitted `context/foundation/infrastructure.md`. Commits happen only when the user asks.

1. **`app.json`:** add `"android": { "package": "dev.zelazny.follow", … }`, keeping the existing adaptive-icon keys.
2. **`eas init`** (agent may run it after login): links the project and writes `extra.eas.projectId` (and `owner`) into `app.json`.
3. **`eas.json`** (new), following the `docs.expo.dev/build/eas-json` examples:
   - `cli.appVersionSource: "remote"`. Validate with the `eas build:configure` output and the schema.
   - `build.development`: `developmentClient`, `distribution: internal`. This profile is not used yet.
   - `build.preview`: `distribution: internal`, `android.buildType: "apk"`, `channel: "preview"`, `environment: "preview"`.
   - `build.production`: `autoIncrement: true`, `channel: "production"`, `environment: "production"`, building an `.aab` (the default).
   - `submit.production.android`: `track: "internal"`.
4. **OTA:** run `npx expo install expo-updates`, then `eas update:configure` (writes `updates.url`, `runtimeVersion` and the channels). Then set `"runtimeVersion": { "policy": "fingerprint" }` in `app.json` (risk register: SDK 58's `balanced` fingerprint default).
5. **Supabase CLI:** run `npm install --save-dev supabase`, which pins the CLI, then `npx supabase init`. This creates `supabase/config.toml`; commit it and leave `supabase/.temp` gitignored as generated.
6. **CLAUDE.md:** add one rule under Tooling: "Supabase CLI v3: target hosted with `--remote` (never `--linked`/`--project-ref`); run `db push --remote --dry-run` and get human approval before `--yes`; `npx supabase db dump` before any remote push." Keep it in line with the existing style.
7. Run `/verify` (Biome, tsc and Jest). `expo-updates` must not break the Jest config workarounds.

## Phase 2 — Supabase link and env (agent, after Phase 0.3)

1. `npx supabase link <project-ref>`. The user provides the ref, and `SUPABASE_DB_PASSWORD` comes from their shell.
2. Verify with `npx supabase migration list --remote` (expect an empty list) and `curl https://<ref>.supabase.co/auth/v1/health -H "apikey: <publishable key>"`, which should return 200.
3. Create the EAS env vars for the `preview` and `production` environments:
   - `eas env:create --name EXPO_PUBLIC_SUPABASE_URL --value … --environment preview --environment production --visibility plaintext`
   - the same for `EXPO_PUBLIC_SUPABASE_KEY` (the publishable key, with visibility `sensitive`).
   - Locally, write the same values to `.env.local`, which is gitignored.

   Never use the `service_role` key.

## Phase 3 — Android preview build on a phone (Expo account only, no Play needed)

1. The **user** runs `! eas build --platform android --profile preview`. The first run prompts to generate the Android keystore; answer Yes.
2. The agent tracks the build with `eas build:list --platform android --limit 1 --json` and `eas build:view <id> --json`.
3. The user installs the APK from the build's install link/QR and confirms the starter app launches (light and dark mode) on Android 14 (the household Pixel 5, the PRD's minimum) and on a current Android version.
4. **Keystore backup (user):** `! eas credentials --platform android`, then download the keystore and store it in a password manager.
5. **OTA smoke test:** the agent runs `eas update --branch preview --message "OTA smoke test" --non-interactive`. The user restarts the app twice and confirms the update was received with `eas update:list --branch preview --json`, using no visible UI change.

## Phase 4 — Google Play internal testing (after Play verification clears)

1. **User, in Play Console:**
   - Create the app "Follow" (app, free), whose package will bind to `dev.zelazny.follow` on the first upload.
   - Create a Google Cloud service account with a JSON key and grant it release permissions for the app in Play Console. Upload the key with `! eas credentials --platform android` (Google Service Account section). The key must not go into the repo.
   - Add internal testers (the user's own Google account and their spouse's).
2. The agent runs `eas build --platform android --profile production --non-interactive --no-wait`. The keystore already exists, so it can run non-interactively.
3. The **user approves**, then runs `eas submit --platform android --latest --profile production`. Per the Expo docs, the first submission "works out of the box" and creates the first internal-testing release.
4. If Play Console blocks rollout pending setup tasks:
   - fill in the content rating, target audience and Data safety form (account email and list contents);
   - publish the privacy policy through GitHub Pages, after `! gh auth refresh -h github.com`, to get the required URL.
5. Testers install from the internal-testing opt-in link.

## Phase 5 — Record what was deployed

Write `context/deployment/deploy-plan.md`. It contains:

- this approved plan,
- an "Executed" section listing what actually ran: build IDs, the EAS project ID, the Supabase project ref and region, the env var names (not their values), the update channel/branch names, and the Play track,
- any deviations.

It serves milestone planning as the source of truth for "what's already deployed".

## Critical files

- `app.json`: `android.package`, `extra.eas.projectId`, `updates.url`, `runtimeVersion`
- `eas.json` (new)
- `package.json`: `expo-updates` dependency, `supabase` devDependency
- `supabase/config.toml` (new)
- `CLAUDE.md`: Supabase CLI v3 rule
- `context/deployment/deploy-plan.md` (new)

## Verification

- After Phase 1: `/verify` passes, and `npx expo config --type public` shows `android.package`, `runtimeVersion.policy = fingerprint` and `updates.url`.
- After Phase 2: `npx supabase migration list --remote` succeeds; the auth health curl returns 200; `eas env:list --environment preview` shows both vars.
- After Phase 3: the build status is `FINISHED` in `eas build:view --json`; the app launches on a physical Android 14 phone (Pixel 5) and a phone on a current Android version; `eas update:list` shows the smoke update on the `preview` branch.
- After Phase 4: `eas submit` reports success; Play Console → Internal testing shows release 1 (versionCode from EAS remote versioning); a tester installs via the opt-in link.

## Approval boundaries (from infrastructure.md)

- **The user runs or approves:** every login, keystore generation and download, service-account upload, `eas submit`, Play Console actions, and any future `supabase db push --remote --yes`.
- **The agent runs unattended:** repo config edits, `eas init`, `eas build` with `--no-wait`, the `build:list`/`view`/`update:list` reads, `eas update` to the `preview` branch, `supabase link` and `migration list --remote`, and `/verify`.

## Executed

Phases 1–3, roadmap F-01 `first-android-deploy`, on branch `chore/first-android-deploy` (commits `3b90368`, `c2ad633`), 2026-11-17 – 2026-11-18. Phase 4 is deferred to F-02 `play-internal-testing`.

| What | Value |
| --- | --- |
| EAS project | `@zelaznym-team/follow`, ID `6c6fc84d-2a52-49f2-871b-99dea06c3353` |
| App identity | display name `Follow`, Android package `dev.zelazny.follow`, version `1.0.0` |
| OTA config | `updates.url` `https://u.expo.dev/6c6fc84d-2a52-49f2-871b-99dea06c3353`, `runtimeVersion.policy` `fingerprint` |
| Supabase project | `follow`, ref `skudzowkkurdbevxwnht`, region eu-central-1 (Frankfurt); CLI `supabase` 3.2.0 pinned as devDependency |
| EAS env (`preview`, `production`) | `EXPO_PUBLIC_SUPABASE_URL` (plaintext), `EXPO_PUBLIC_SUPABASE_KEY` (sensitive, publishable key); mirrored in gitignored `.env.local` |
| Preview build | `90a6e460-6975-4161-a67e-cd0dd95462d5` — `FINISHED` 2026-11-17, APK, internal distribution, channel `preview`, versionCode 1, runtime `fd1fcb1206d0b904ab19a654a68ac8bb90a227b4`, commit `c2ad633` |
| Update channel / branch | channel `preview` → branch `preview` (production channel `production` reserved for F-02) |
| OTA smoke update | branch `preview`, group `897f5b6f-5970-4349-8840-28e36a0e43cc`, message "OTA smoke test", android only, same runtime as the build; launched by the Pixel 5 after two cold restarts — 1 launch, 0 crashes (`eas update:view <group> --insights`) |
| Android keystore | generated by EAS on the first preview build; backed up as base64 in Apple Passwords, SHA-256 restore check passed (2026-11-18) |
| Devices verified | Pixel 5 (Android 14) and current-Android emulator — starter launches in light and dark mode (2026-11-18) |

### Deviations

- The user ran `supabase login` and `supabase link` (planned for the agent). CLI v3 `link` asked for no DB password. The first link went to the wrong project (`ydyoheduzcnqaakkrfwy`, eu-north-1) and was redone against `skudzowkkurdbevxwnht`.
- The EAS project is owned by the account `zelaznym-team`, not `zelaznymar`: it is the only account the current login exposes, with credentials limited to the Developer role.
- `eas update:configure` wrote `android.runtimeVersion: { policy: "appVersion" }`; it was replaced by the top-level `fingerprint` policy.
- `eas update` in non-interactive mode requires `--environment`; the smoke update ran with `--environment preview --platform android`.
- `eas env:create` is deprecated in eas-cli 27.10 — use `eas env:set` next time.
- Agent sandbox: npm needs `--cache $TMPDIR/npm-cache` (root-owned files in `~/.npm`), `expo install` needs `EXPO_OFFLINE=1`, the Supabase CLI needs `DO_NOT_TRACK=1`; `eas update` uploads to `update-assets-upload-production.storage.googleapis.com`.

### 2026-11-18 — S-01 `account-sign-in`: hosted auth settings

`supabase config push` (reviewed by the user) applied `supabase/config.toml` to project `skudzowkkurdbevxwnht`: `auth.site_url` `follow://`, `auth.email.enable_confirmations` `false`, `auth.minimum_password_length` `8`, `auth.password_requirements` `letters_digits`. All other sections were aligned to the hosted values first, so nothing else changed; `supabase config diff` afterwards reports no differences.

### 2026-11-18 — S-01 `account-sign-in`: preview build

| What | Value |
| --- | --- |
| Preview build | `2e7aa089-1282-423c-a423-0bf82cf2279c` — `FINISHED` 2026-11-18, APK, internal distribution, channel `preview`, versionCode 1, runtime `7c659defc2f12bd944574fbecaffd57cb2956734`, commit `782c809` |
| What it adds | email/password sign-in and register, auth gate, Account tab with sign-out (supabase-js session stored under `follow-auth` via `expo-sqlite` localStorage) |
| Runtime | new fingerprint (F-01 was `fd1fcb12…`): the F-01 APK does not receive OTA updates published for this build, so reinstall from the new build |
| OTA updates on `preview` (2026-11-20) | `bcb80d1f` and `d0d0d5d9`: temporary sign-in diagnostics for check 3.7 (never committed); `ad51a27c`: same code as `782c809`, removes them |

### 2026-11-20 — S-02 `shopping-lists`: first migrations

| What | Value |
| --- | --- |
| Backup before the first push | `npx supabase db dump --remote` (schema) to `~/follow-backups/2026-11-20-pre-s02-schema.sql`, outside the repo, run by the user (Docker is not reachable from the agent sandbox) |
| `20261120204123_create_shopping_lists.sql` | Table `public.shopping_lists` (`id`, `user_id` default `auth.uid()` → `auth.users` on delete cascade, `name` null or 1–80 chars, `created_at`), index `(user_id, created_at desc)`, RLS with 4 owner policies `to authenticated`, `select/insert/update/delete` granted to `authenticated`; function `public.ping()` returning 1, execute granted to `anon` and `authenticated` |
| `20261120205749_revoke_anon_shopping_lists.sql` | `revoke all on public.shopping_lists from anon` (see deviation below) |
| `20261120211932_tighten_default_privileges.sql` | `public` default privileges for role `postgres` no longer grant tables, sequences or functions to `anon`/`authenticated`; `authenticated` keeps only `select/insert/update/delete` on `shopping_lists`; explicit `grant all … to service_role` (Phase 1 review F1/F2) |
| Applied by | the user: `db push --remote --dry-run` reviewed, then `--yes` (all three migrations) |
| REST checks (publishable key) | `GET /rest/v1/shopping_lists` → `401` `permission denied for table shopping_lists`; `POST /rest/v1/rpc/ping` → `1` |
| Generated types | `sh scripts/gen-types.sh` → `src/lib/database.types.ts` (excluded from Biome) |

#### Deviations

- **Default privileges.** Supabase changelog 45329 says new `public` tables have received no Data API grants since 2026-10-30. This project still applied the old default privileges: `anon` received grants on `shopping_lists`, and an anonymous `GET` returned `200 []`, with RLS the only barrier. The second migration revokes them. Future tables need an explicit `revoke … from anon` (or the schema's default privileges changed) until the project's defaults match the changelog.
- **Checked after the third migration** (SQL editor, 2026-11-20):
  - `shopping_lists` grants: `authenticated` has DELETE, INSERT, SELECT and UPDATE; `postgres` and `service_role` have all; `anon` has none.
  - `pg_default_acl` for `postgres` in `public`: only `postgres` and `service_role`.
  - Defaults owned by `supabase_admin` (objects created from the dashboard or by Supabase tooling) still grant to `anon`/`authenticated`. Schema changes go through migrations only (`infrastructure.md:98`).
- **Sandbox.** `supabase db push --remote --dry-run` and `supabase migration list --remote` hang at "Initialising login role…" in the agent sandbox; the user runs them. `supabase gen types --remote` works from the sandbox.

### 2026-11-20 — S-02 `shopping-lists`: OTA rollout and keep-alive

| What | Value |
| --- | --- |
| OTA update | branch `preview`, group `240798b5-02f1-408e-b12d-280b19eacbe7`, message "S-02 shopping lists", android only, runtime `7c659defc2f12bd944574fbecaffd57cb2956734` (the S-01 APK `2e7aa089`); no new build |
| Review-fix OTA (2026-11-21) | branch `preview`, group `7ddb40ba-0f39-428c-99b9-a919dd73072a`, message "S-02 phase 2 review fixes", runtime `7c659def…`, commit `145684f`: bounded offline loads (5 s), announced status messages, Lists stack anchor |
| Stray update | group `5a48d52a-eb1a-4487-ae93-3ad4101219e7` went out first on runtime `1b822e8b…`, because the `gen:types` npm script changed the fingerprint (`packageJson:scripts`). No installed build has that runtime, so nothing receives it. Type generation moved to `scripts/gen-types.sh` |
| Keep-alive | `.github/workflows/supabase-keep-alive.yml`: `POST /rest/v1/rpc/ping` with the publishable key, cron `17 6 */2 * *` (UTC) plus `workflow_dispatch`; repo secrets `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`. Scheduled runs start once the workflow is on `main`. GitHub disables schedules in public repos after 60 days without repo activity; re-enable under Actions if that happens |
| Devices verified (2026-11-20) | Pixel 5 over OTA: create named and unnamed lists, reopen, delete with confirmation, Account icon, light and dark mode; airplane mode keeps the session and shows the offline message, Retry loads after reconnecting. Emulator: lists created on the Pixel appear for the same account |

### 2026-11-21 — S-03 `store-and-zones`: migrations

| What | Value |
| --- | --- |
| Backup before the first push | schema dump to `~/follow-backups/2026-11-21-pre-s03-schema.sql`, outside the repo, run by the user |
| `20261121120000_create_store_and_zones.sql` | Table `public.stores` (one per user via `unique (user_id)`, `name` 1–80 chars, `unique (id, user_id)` as the target for composite FKs), RLS with owner policies for select/insert/update, no delete policy or grant. Table `public.zones` (`(store_id, user_id)` → `stores` on delete cascade, `name` 1–40 chars, case-insensitive unique index `zones_store_id_name_key` on `(store_id, lower(name))`, `position` with deferrable unique `zones_store_id_position_key`), RLS with 4 owner policies. Trigger `zones_set_position` appends a new zone at the end and locks the store row. RPC `public.move_zone(uuid, text)` (security invoker) swaps a zone with its neighbour; execute granted to `authenticated` only. `shopping_lists.store_id` nullable, composite FK `on delete set null (store_id)`, filled on insert by trigger `shopping_lists_set_store`. Every new function has `revoke execute … from public`; no `anon` grants |
| Backup before the second push | schema dump to `~/follow-backups/2026-11-21-pre-s03-review-schema.sql`, run by the user |
| `20261121130000_harden_store_and_zones.sql` | Phase 1 review F1–F5: `authenticated` may update only `stores (name)` and `zones (name, position)`; `zones_set_position` raises `PT404` when the store is not visible; both store-row locks are `for no key update`; `move_zone` raises `PT404` (HTTP 404) for a missing zone; indexes `zones_user_id_idx` and `shopping_lists_store_id_idx`; `btrim(name) = name` checks on both name columns |
| Applied by | the user, 2026-11-21: `db push --remote --dry-run`, then `--yes`, once per migration (dry-run output was not pasted into the session); `migration list --remote` shows both on remote |
| REST checks (publishable key, after each push) | `GET /rest/v1/stores` and `GET /rest/v1/zones` → `401` `permission denied for table …`; `POST /rest/v1/rpc/move_zone` → `401` `permission denied for function move_zone`; `zones_set_position` not exposed (`404`); `POST /rest/v1/rpc/ping` still → `1` |
| Grants check (SQL editor, 2026-11-21, after the first push) | `authenticated` has SELECT, INSERT and UPDATE on `stores` and SELECT, INSERT, UPDATE and DELETE on `zones`; `postgres` and `service_role` have all; `anon` has none. The second push then replaced the table-level UPDATE with column-level `update (name)` on `stores` and `update (name, position)` on `zones` (visible in `information_schema.column_privileges`, not re-queried) |
| Generated types | `DO_NOT_TRACK=1 sh scripts/gen-types.sh` → `src/lib/database.types.ts` (`stores`, `zones`, `shopping_lists.store_id`, `move_zone`) |

#### Deviations

- **Type generation in the sandbox.** Supabase CLI 3.2.0 crashes in the agent sandbox while writing `~/.supabase/telemetry.json`; running the script with `DO_NOT_TRACK=1` avoids it. `scripts/gen-types.sh` is unchanged.

### 2026-11-21 — S-03 `store-and-zones`: OTA rollout

| What | Value |
| --- | --- |
| OTA update | branch `preview`, group `8ad377dd-1128-4961-8099-4fba38060f70`, Android update ID `01a1ff07-63f8-74fb-955e-785bd872303b`, message "S-03 store and zones", android only, runtime `7c659defc2f12bd944574fbecaffd57cb2956734` (same as S-02; a local `expo-updates fingerprint:generate --platform android` matched before publishing), commit `cac2c70`; no new build |
| Assets | 3 new (Store tab icon) uploaded, 36 reused |
| Checked before publishing (2026-11-21) | Phase 3 manual checks on the web dev server and the emulator: name the store, add, reorder, rename and delete zones, duplicate name refused, reload keeps the order; a new list gets `store_id` while an older list keeps `null`; a second account sees no store |
| Devices verified (2026-11-21) | Pixel 5 over OTA: Store tab with icon, name the store, add, reorder, rename and delete zones, order kept after reopening the app, light and dark mode; airplane mode shows the offline message on the Store tab, Retry loads after reconnecting, Lists unchanged. Emulator: store, zones and order match the Pixel 5 for the same account |
| Review-fix OTA (2026-11-21) | branch `preview`, group `fdea34a0-1c0a-420d-a0f3-34ecd7f33f59`, message "S-03 full review fixes", android only, runtime `7c659def…`, commit `07f2af5`: a duplicate zone name reloads the zones, and renaming a zone deleted elsewhere says it no longer exists; launched on the Pixel 5 — 1 launch, 0 crashes (`eas update:view <group> --insights`) |

#### Follow-ups

- **Web, offline first open.** In dev on web, opening a screen for the first time while offline fails with "Failed to fetch": expo-router (SDK 58) loads web routes on demand (`asyncRoutes`, on by default for web). Native is unaffected. Turning it off (`expo-router` plugin `asyncRoutes: { web: false }` in `app.json`) changes the runtime fingerprint, so it waits for the next native build.
- **`shopping_lists` UPDATE grant (full review F5).** Done in S-04: `20261228171713_create_products_and_list_items.sql` revokes UPDATE from `authenticated`; the app updates no list column.
- **Add-zone keyboard (Phase 3 review F8, skipped).** Keyboard insets and Enter dropping focus on the add-zone field are unhandled; recheck on an iPhone when iOS ships.

### 2026-12-28 — S-04 `add-product-with-zone`: migration

| What | Value |
| --- | --- |
| Backup before the push | schema dump to `~/follow-backups/2026-12-28-pre-s04-schema.sql`, outside the repo, run by the user |
| `20261228171713_create_products_and_list_items.sql` | Tables `public.products` (select/insert) and `public.list_items` (select/insert/delete, `update (quantity)`) for `authenticated`, RLS with owner policies, composite FKs on `(id, user_id)`; function `public.add_list_item` (security invoker), execute granted to `authenticated` only; `revoke update on public.shopping_lists from authenticated` |
| Tested locally first | `npx supabase test db`: 7 files, 179 assertions, pass |
| Applied by | the user, 2026-12-28: `db push --remote --dry-run` (listed only this migration), then `--yes`; `migration list --remote` shows it on remote |
| Generated types | `sh scripts/gen-types.sh` → `src/lib/database.types.ts` (`products`, `list_items`, `add_list_item`) |

### 2026-12-28 — S-05 `offline-marking`: migration

| What | Value |
| --- | --- |
| Backup before the push | schema dump to `~/follow-backups/2026-12-28-pre-s05-schema.sql`, outside the repo, run by the user |
| `20261228202017_add_list_item_marks.sql` | Columns `list_items.mark` (null, `bought` or `unavailable`) and `list_items.marked_at`, with `update (mark, marked_at)` granted to `authenticated`; function `public.set_item_mark` (security invoker), which ignores a mark older than the stored one and limits its time to `now()`, execute granted to `authenticated` only |
| Tested locally first | `npx supabase test db`: 8 files, 208 assertions, pass |
| Applied by | the user, 2026-12-28: `db push --remote --dry-run` (listed only this migration), then the push; `migration list --remote` shows it on remote |
| Generated types | `DO_NOT_TRACK=1 sh scripts/gen-types.sh` → `src/lib/database.types.ts` (`mark`, `marked_at`, `set_item_mark`) |

### 2026-12-28 — S-05 `offline-marking`: OTA rollout

| What | Value |
| --- | --- |
| OTA update | branch `preview`, group `b1acc01a-d1b3-4127-81fd-c1c56444e165`, Android update ID `01a2beb0-0020-701b-9a9c-c1a09e52f79d`, message "S-05 offline marking", android only, runtime `7c659defc2f12bd944574fbecaffd57cb2956734` (a local `expo-updates fingerprint:generate --platform android` matched before publishing); no new build. Published from `53fc4d7` plus the then uncommitted Phase 4 changes, later amended into `451900b` |
| Checked before publishing | Swiping on the emulator, the mark buttons on the web dev server |
| Devices verified (by the user) | Pixel 5 over OTA: marks made in airplane mode survive closing the app and arrive after reconnecting, also after more than an hour offline; TalkBack reads the marks and its actions work; swipes near the edge do not trigger the back gesture; with two devices the later mark stays |

#### Deviations

- **EAS uploads in the sandbox.** `eas update` now uploads to `storage.googleapis.com` and `update-assets-upload-us-central1-production.storage.googleapis.com`; with either blocked it fails and publishes nothing.

### 2026-12-29 — S-06 `route-ordered-list`: OTA rollout

| What | Value |
| --- | --- |
| OTA update | branch `preview`, group `e17e154c-e0f2-4b22-a465-d7991a0c6864`, Android update ID `01a2c1d2-27e7-76b2-a5f1-7f1add8b3a45`, message "S-06 route-ordered list", android only, runtime `7c659defc2f12bd944574fbecaffd57cb2956734` (a local `expo-updates fingerprint:generate --platform android` matched before publishing), commit `298923b`; no new build |
| Checked before publishing | `/verify` (351 tests); the kitchen sink in light and dark mode, and reordering zones on the web dev server |
| Devices verified (by the user, 2026-12-29) | Pixel 5 over OTA: in airplane mode a list saved by the previous version opens with every item under a zone heading; headings follow the Store tab's route, also after reordering zones; a list opened after the update keeps route order offline, and marks survive closing the app; TalkBack announces the headings and reads the zone in each row |
| First-open times, touch to grouped items | Pixel 5, five lists of 20 items: 0.73, 0.57, 0.54, 0.51 and 0.66 s; median **0.57 s** (target under one second). Counted from the first frame with the touch dot, in a screen recording read frame by frame |
| Reopening times | Two of the same lists: 0.46 and 0.42 s |

### 2026-12-29 — S-07 `product-memory-search`: migration

| What | Value |
| --- | --- |
| Backup before the push | schema dump to `~/follow-backups/2026-12-29-pre-s07-schema.sql`, outside the repo, run by the user |
| `20261229222211_set_product_zone.sql` | Update policy on `products` for the owner, with `update (zone_id)` granted to `authenticated`; function `public.set_product_zone` (security invoker), which moves a product to an existing or new zone in one transaction and returns the zone, execute granted to `authenticated` only |
| Tested locally first | `npx supabase test db`: 9 files, 241 assertions, pass |
| Applied by | the user, 2026-12-29: `db push --remote --dry-run`, then the push; `migration list --remote` shows it on remote |
| Checked after the push (by the user) | The installed app still opens a list and adds a product |
| Generated types | `DO_NOT_TRACK=1 sh scripts/gen-types.sh` → `src/lib/database.types.ts` (`set_product_zone`); the agent sandbox has to allow `api.supabase.com` |

### 2026-12-29 — S-07 `product-memory-search`: OTA rollout

| What | Value |
| --- | --- |
| OTA update | branch `preview`, group `e343b8bc-084f-473a-99ad-1afc71c7729f`, Android update ID `01a2c3bd-697e-7c7c-9e93-8cc7b964064f`, message "S-07 product memory search", android only, runtime `7c659defc2f12bd944574fbecaffd57cb2956734` (a local `expo-updates fingerprint:generate --platform android` matched before publishing), commit `3a7430c`; no new build |
| Checked before publishing | `/verify` (379 tests); the kitchen sink, and moving products between zones on the web dev server |
| Devices verified (by the user, 2026-12-29) | Pixel 5 over OTA: suggestions are visible above the keyboard and one tap picks one; a moved product is under its new heading with its quantity and mark; in airplane mode it stays there and changing a zone says it needs a connection; TalkBack reads suggestions, "On this list" and the zone button |
| Swipe fix, same day | branch `preview`, group `78f5582e-4979-46d8-8809-885aceb45a3c`, Android update ID `01a2c3c5-e0dc-7bb2-b4b9-ed1ce2f8cb0f`, message "Stop scrolling from marking items on a list", android only, same runtime, commit `e6ece80` (380 tests). Scrolling moved rows sideways and sometimes marked them, a problem from S-05; a row now needs 20 points sideways to move and an 80-point pull to be marked. The user confirmed on the Pixel 5 that it feels good |
| Review fixes, same day | branch `preview`, group `f2695024-fa2c-43c4-b8f3-e3264d2d7e5e`, Android update ID `01a2c3d1-0fe8-79ea-9842-f6d53b358bf0`, message "Cancel late zone changes and save moves on the phone", android only, same runtime, commit `6ab87fe` (382 tests): a zone change reported as offline is cancelled if it has not been sent yet, and a confirmed move is always written to the copy on the phone. Checked by the user on the Pixel 5 |

### 2026-12-29 — S-08 `new-device-restore`: preview build

| What | Value |
| --- | --- |
| Preview build | `0f3bcf3d-7912-4010-aa12-cece516badf8` — `FINISHED` 2026-12-29, APK, internal distribution, channel `preview`, versionCode 1, runtime `7c659defc2f12bd944574fbecaffd57cb2956734`, commit `c44d4de` |
| Install page | `https://expo.dev/accounts/zelaznym-team/projects/follow/builds/0f3bcf3d-7912-4010-aa12-cece516badf8` |
| Why | The S-01 APK `2e7aa089` contains only sign-in and account; a new phone would show later features only after an update was downloaded and the app restarted. This APK contains S-02 to S-07 |
| Runtime | unchanged (a local `expo-updates fingerprint:generate --platform android` matched before building), so installs of both APKs receive the same OTA updates |
| Checked before building | `/verify` (384 tests) and `npx supabase test db` (10 files, 248 assertions), including the new restore tests |
| Started by | the user: in the agent sandbox `eas build` fails at `git config core.ignorecase false` |
| Devices verified (by the user, 2026-12-30) | Samsung Galaxy S22 (Android 16), which never had the app: the first launch shows sign-in; after signing in, before any restart, the Lists, Store and Account tabs are there; store name, zone order and remembered products with their zones match the Pixel 5, which stays signed in and works |

#### Setting up a new phone

- Install this APK or a newer one, not the S-01 APK `2e7aa089`. The APK ages as OTA updates ship: build a new one if it lacks features the phone should have at first launch.
- Android backup is on (`android.allowBackup` is not set), so Android may restore an old login and saved lists. If the first launch is already signed in, clear the app's storage and sign in. A login copied from another phone can make both phones sign in again; data in the account is not affected.
- The app has no password reset: a forgotten password is reset in the Supabase dashboard.
