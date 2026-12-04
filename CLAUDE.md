# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Inner Circle Nepal mobile app (Expo SDK 58, React Native 0.88, Expo Router, TanStack Query v5, TypeScript strict). Read `AGENTS.md` too: it requires checking the versioned Expo docs before touching any Expo/EAS API.

## Commands

```bash
npm run start              # Metro (dev client), against production
npm run start:local        # Metro against the local backend (see "Local backend" below)
npm run adb:reverse        # forward the phone's local ports over USB (re-run after any replug)
npm run bots -- <cmd>      # local bot rooms: live <bot> | book <bot> [min] | golive <slug> | end <slug> | list | avatars (re-upload their pictures after a db reset)
                           # join <slug> [bot…]: bots sit in your live room as listeners until Ctrl-C (LiveKit client in supabase/scripts/livekit-bots/, installed on first use)
                           # invite only: lock <slug> [off] | members <slug> [off] (let members invite) | ask <slug> <bot> (a bot asks to join your room) | letin <slug> <username> (approve you in a bot's room)
                           # staff: local newsroom login staff@local.test / staff1234 (superadmin), re-run after a db reset
                           # sweep: run the 5-minute unattended-room check every minute until Ctrl-C (the droplet's cron does this in production)
                           # chat/applause (join from the phone first): say <slug> <bot> [text] | chatter <slug> [n] | unsay <slug> [bot] | clap <slug> [bot] | react <slug> [rounds] | chat <slug> | reports
                           # coins/gifts (test coins, local only): coins <username> [n] | gift <slug> <bot> [gift] | wallet <username>
npm run check              # typecheck + lint + test: run before calling work done
npm run typecheck          # tsc --noEmit
npm run lint               # eslint
npm run test:offline       # all tests except the live-backend one
npx vitest run tests/chautariRoom.test.tsx          # one file
npx vitest run tests/chautariRoom.test.tsx -t "raised hand"   # one test by name
npx expo install <pkg>     # never npm/yarn add
```

`tests/liveApi.test.ts` hits the real Supabase project and fails without network or `.env` (it also asserts live data counts that drift). Use `test:offline` unless you mean to test the backend.

Builds go through EAS (`npx eas-cli@latest build --profile development|production --platform android|ios`). A release is built from its `release/x.y.z` branch after `npm ci` there (`node_modules` follows the last install, not the checked-out branch), then tagged `vx.y.z`; `main` carries features that are switched off and may add native modules a release doesn't need. The development build loads JS from Metro, so JS-only changes need only a Metro reload; adding a package with native code, or changing native config in `app.json` (plugins, icons), needs a new build. `eas.json` uses `appVersionSource: remote` + `autoIncrement`: only bump `expo.version` in `app.json` by hand.

Android can be built on this laptop (JDK 17 and `~/Android/Sdk` are installed); iOS builds only on the cloud.
- Dev build: `npx expo prebuild --clean --platform android` (only after native config changes; `android/` is gitignored and our native code lives in `modules/` and `plugins/`), then `npx expo run:android`. It is signed with a local debug key, so uninstall an EAS-signed dev build first.
- Store build: `npx eas-cli@latest build --profile production --platform android --local` signs with the upload key stored on EAS and writes `build-<timestamp>.aab` to the repo root (gitignored). Never ship a plain Gradle release build: it carries the wrong key.
- Android `.aab`s are uploaded by hand in Play Console (no Play service account is set up). iOS goes up with `npx eas-cli@latest submit --platform ios --latest`, through the App Store Connect API key stored on EAS. App Store Connect itself is Sudip Dai's account.

## Parallel sessions and shared resources

Several Claude Code sessions may work on ICN at once, each in its own git worktree of this repo (`git worktree add ../ICN-app-<topic> -b feat/<topic>`, then `npm ci`; site work also starts from here). Things that exist only once are queued by `icn-lock` (`~/Desktop/ICN/tools/icn-lock`) through the hooks in `.claude/settings.json`:
- `lab`: the phone, adb, Metro, bots and the whole local backend (Supabase, LiveKit, the local site server, the recording test).
- `droplet`: ssh/scp/rsync to `icn`.
- `vault`: writes to the notes vault (released at the end of each turn).
- `git-main`: merging and pushing (released at the end of each turn).

Rules:
- If a hook refuses a command because a resource is in use, don't work around it (no other port, no second Metro, no rephrased command): run `icn-lock wait <resource>` with `run_in_background`, carry on with work that doesn't need it, and tell the user if nothing else is left.
- If a refusal, or a background `icn-lock wait` ending with exit code 3, says **DEADLOCK**: tell the user straight away which sessions (by folder) hold and wait for what, and ask which should give way. Don't release anything on your own. Restart the wait in the background and carry on. If the user tells this session to give way: stop what it started for the resource (Metro, bots, servers), `icn-lock release <resource>`, keep waiting; using it later takes it again.
- Before a phone test the user will spend a while on, `icn-lock take lab "<what>"`. That hold, and starting Metro, bots, the dev server or the local backend, lasts until released (one-off commands lapse after 10 min unused). When done, stop the Metro, bots and servers this session started, then `icn-lock release lab`. Same for `droplet`. `icn-lock status` shows who holds what, and any deadlock.
- Avoid merge conflicts by owning files, not by luck: only one session at a time changes `CLAUDE.md`, `package.json`/`package-lock.json` (`npx expo install`), `app/_layout.tsx`, `src/theme/`, `useChautariRoom.ts`, or the site's `authorize.ts`. Merge small branches into `main` often.
- Vault note: `Commands/Parallel Claude Code sessions.md`.

## Local backend (testing without production)

A full copy of the backend runs on this laptop so pushes, rooms and follows can be tested without touching production. Vault note 21 explains it.
- **Supabase** in Docker (`npx supabase start`, `npx supabase db reset`). `supabase/migrations/20261118000000_baseline.sql` is a dump of production's schema; its webhook triggers call `http://kong:8000/functions/v1/...` with a made-up local secret (`supabase/functions/.env`). `supabase/seed.sql` adds the bot readers and the reminder cron job; `supabase/seed/content.sql` is production's public content, generated by `supabase/scripts/dump-content.sh` and gitignored.
- **Site** with `npm run dev` (port 3001), reading its own gitignored `.env.development.local` (local Supabase, Clerk development instance, local LiveKit). Its Content Security Policy adds the local Supabase origin only outside production builds and only when `NEXT_PUBLIC_SUPABASE_URL` is local (`next.config.ts`); without that the browser blocks it and the newsroom login just says the password didn't work. Local newsroom login: `npm run bots -- staff`.
- **LiveKit** from the site repo's `infra/livekit/local/` (ICE over TCP 7881 on `127.0.0.1`, so audio fits through `adb reverse`).
- **App**: `npm run start:local` copies `local-backend.env` to `.env.development.local`, which Expo reads only in development and which beats `.env`; `npm run start` deletes it again. Both files are in `.gitignore` and `.easignore`. Don't name an env file `.env.<anything>` unless Expo knows the name: Metro bundles every `.env*` file and crashes on unknown ones.
- `EXPO_PUBLIC_STORAGE_URL` is set only locally: copied stories still point at production's Storage, and images must be resized there.
- The `adb reverse` mappings vanish whenever the adb server restarts or the phone reconnects ("couldn't reach the newsroom"); run `npm run adb:reverse` again.
- Never run `supabase db reset` or `db push` with `--linked`/`--remote`: production's migration history is empty, and production schema changes are still applied by hand.
- To confirm a hand-applied change in production, use `npx supabase db query --remote --read-only "select …"` (the session refuses writes; without `--read-only` the CLI asks for consent). Check what the public key can do with REST calls using `EXPO_PUBLIC_SUPABASE_ANON_KEY`.
- Locally, `npx supabase migration up` applies only new migration files and keeps local data; `db reset` rebuilds everything.

## Notes vault (Obsidian)

`/home/setobagh/Desktop/ICN/ProjectInfo/ICN-app/` is the project's Obsidian vault, outside both repos and part of the working routine:
- `Developer Education/`: numbered conceptual notes (`NN-topic.md`), indexed in `00-README.md`. After a piece of work that taught something new, add or extend a note: generalised lessons and why, not a changelog of edits; a short command table at the end.
- `Deferred work/`: deferred work and open items, numbered by topic. Check it before starting new work, and add anything the user postpones.
- `Where we left off/where-we-left-off.md`: only the context of the last session (state of repos, builds, stores, and what is next). Read it first in a new session; rewrite it at the end of one.
- `Feature Requests.md`: feature requests from Sudip Dai and readers, noted by the user. Strike items through when shipped.
- `Commands/`: command references (indexed in `00-README.md`).

Never write secrets or personal email addresses there.

Do not remove the `typescript` override in `package.json` (see README: it keeps `npm ci` working on the EAS image).

## Architecture

### Our backends, and which one to call

Outside data feeds (Nepal Rastra Bank forex, YoNEPSE market data) are listed in the map under "Backend contracts".

- **Supabase (anon key)**, `src/lib/api/supabase.ts` / `queries.ts`: public reads (articles, categories, tags, forex) protected by RLS, and the push-token RPCs. Never put a service-role key in the app.
  - **Which project** is decided by the site, not the build (from 1.3.5): `GET /api/app/version` may carry `supabase: { url, key }` (site settings `APP_SUPABASE_URL` / `APP_SUPABASE_PUBLISHABLE_KEY`). `BackendSync` (`src/features/appUpdate/`) applies it, `src/lib/storage/backendConfig.ts` remembers it, and `app/_layout.tsx` waits for the remembered one (with the fonts) before any screen reads. The built-in `EXPO_PUBLIC_SUPABASE_*` values are only the fallback. `src/lib/api/backendConfig.ts` accepts only https on `*.supabase.co` or `icn.news` and public keys (publishable or `anon` JWT); development builds also accept the laptop's local Supabase. A switch rebuilds the client (`getPublicSupabase()` is called per request, so callers follow), resubscribes Realtime (`useLiveRoomUpdates` watches `onBackendChange`), refetches every query and re-registers the push token. The site saying nothing keeps the current project; rolling back means naming the old one. This is how the database moves without a forced update (vault `Deferred work/10` and `11`).
- **Website API**, the sibling Next.js repo at `../../site/site` (deployed to a DigitalOcean droplet, not Vercel). Calls that need to know *who* the reader is send a Clerk session as `Authorization: Bearer`. Some routes are public (Chautari `discover` and room details, public profiles, newsletter, contact).
  - `/api/chautari/*` via `CHAUTARI_API_URL` (`https://api.icn.news`, `src/lib/api/chautari.ts`): rooms, join tokens, hands, moderation, banners, scheduling.
  - `/api/reader/*`, `/api/newsletter`, `/api/contact` via `SITE_URL` (`https://icn.news`, `readerProfile.ts`, `newsletter.ts`): profiles (including other readers' public profiles), follows, newsletter, contact desk.
  Since the migration off GoDaddy, both addresses reach the same Next.js process on the droplet. They stay separate variables so Chautari could move to its own host later; the comment in `src/constants/config.ts` describes that intended split, not today's setup.
  The server decides permissions; the app only displays them. Many features need a change in both repos.
- **Supabase Edge Functions + SQL** in `supabase/`: push senders (`send-breaking-push`, `send-chautari-live-push`, `send-reminder-push`) triggered by database webhooks or `pg_cron`. Production schema changes (here and in the site repo's `supabase/`) are still applied by hand in the Supabase SQL editor; there is no migration runner against production. This repo's hand-applied history is in `supabase/legacy-migrations/`; `supabase/migrations/` holds only the baseline dump the local stack is built from. When you change production's schema, add a new migration file here too so the local copy keeps up. Deploy order is always database → site → app.

### Identity

Clerk handles sign-in (email OTP only; `app/sign-in.tsx` silently fills the username/password Clerk requires). The reader's public identity is a `reader_profiles` row in Supabase (username, display_name, bio, avatar_url), read through `useMyProfile()`. A signed-in reader without a row is sent to `/profile/complete` by `ProfileCompletionGate` (mounted in `app/_layout.tsx`) and by the sign-in flow. `needsCompletion` is true only when the request *succeeded* and returned no profile (404 → `null`); a failed request is `isError`, never "no profile", or an offline reader would be sent to sign up. After signup `/profile/complete` goes back to where the reader came from. Anything the server labels with the reader's name at the moment it happens (a Chautari join token) must wait for the profile, or the name is "Guest" for good. Use `profile.display_name`, not Clerk's `fullName`/`firstName`, anywhere a name is shown.

The profile is cached per account (`myProfileKey(clerkUserId)`), and `needsCompletion` also waits for any refetch to finish: a `null` cached while signed out (TanStack's `refetch()` ignores `enabled`, so `useMyProfile`'s `refetch` is guarded) once sent existing readers to the signup form after a fresh install. The sign-in flow asks the server directly (`getMyProfile`) rather than trusting the cache. Sign-in falls through to sign-up only on Clerk's `form_identifier_not_found`; any other error (e.g. Clerk's code rate limit) is shown as it is.

Until Clerk has read the saved session (`useAuth().isLoaded`), `isSignedIn` is undefined: screens show a spinner or nothing there, never their signed-out state ("Sign in to join"), or it flashes on every cold start. Signing out and deleting the account keep a spinner up until they finish, for the same reason.

Builds can run without Clerk configured (`isClerkConfigured`). Clerk hooks throw outside `<ClerkProvider>`, so screens use an outer component that returns a fallback when unconfigured and an inner `...Active` component that calls the hooks.

### Navigation

`app/_layout.tsx` is the root Stack plus providers (theme, persisted query client, bookmarks, active Chautari room, push nudge, Clerk). The five tabs live in the `app/(tabs)/` group, rendered by a Tabs navigator with its own bar hidden (`tabBar={() => null}`) so screens stay mounted; the visible bar is the custom `src/components/BottomNav.tsx`. New non-tab routes get a `Stack.Screen` entry in `_layout.tsx` for their animation.

Tapping the tab you are already on calls `emitTabReselect(href)` (`src/lib/navigation/tabReselect.ts`); a screen subscribes with `onTabReselect`. Home goes back to the first story, or refreshes when already there. The other tabs use `useTabReselectTop(href, scrollToTop, refresh?)` (`src/lib/navigation/useTabReselectTop.ts`): back to the top, or at the top refresh (Explore, Chautari) or nothing (Bookmarks, Settings). React Navigation's `useScrollToTop` doesn't work here, because the bar is our own.

Every screen that loads data distinguishes loading, not found (the server's answer: show `EmptyState` with a way out), failed (`ErrorState` with Try again) and empty. `ErrorState` always says "Connection issue", so don't use it for refusals or missing things. Back buttons use `router.canGoBack() ? router.back() : router.replace(...)`, because a screen opened from a link has no history. `app/+not-found.tsx` replaces Expo's "Unmatched Route" screen.

Feedback (vault note 27): a state that persists shows on the control itself (the raised hand is a red, pulsing `HandButton`, announced to screen readers), confirmations are toasts (`useToast()` from `src/components/Toast.tsx`; any `<Modal>` that shows them renders a `<ToastHost />`), every error uses `ErrorMessage` (`src/components/ErrorMessage.tsx`: block or compact, one optional action, a × where closing makes sense), and dialogs are only for destructive actions: our own sheet in the app's style (e.g. `LeaveSheet`: leave quietly or end the room, then a confirm step that a stray tap can't trigger), not `Alert.alert`, which can't be styled. Single questions (sign out, delete account, remove a person, start early, cancel a booking, delete a chat message) use `ConfirmSheet` (`src/components/ConfirmSheet.tsx`): hold a `ConfirmRequest | null` in state; if `onConfirm` returns a promise the sheet spins until it settles. A sheet opened from another closing sheet waits a moment on iOS, or it never shows. Don't add text banners with a Dismiss button.

### Links (App Links, Universal Links, notification taps)

Vault note 22 explains the whole path.
- **Incoming links** from the OS (shared `https://icn.news/...` links, `icn://`) go through `app/+native-intent.tsx` → `systemLinkTarget` in `src/utils/deepLinks.ts`: web paths are rewritten to app routes (`/{section}/{story}` → `/article/{story}`, `/chautari/{slug}` stays), a path it can't read is returned unchanged and lands on `+not-found` (never hand an icn.news link back to the OS, which could loop, and don't open anything from the hook: on a cold start it runs before there's a screen), anything else passes through. It must never throw. There is no `Linking` listener in `_layout.tsx`: that used to open screens twice.
- **Notification taps** are not OS links: `navigateToUrl` in `_layout.tsx` calls the same `resolveDeepLink`. Specific prefixes (`chautari`, `search`, the reserved words) must stay ahead of the generic `/{section}/{story}` rule.
- **Which links open the app** is decided by the phone at install time:
  - Android: `android.intentFilters` in `app.json` (`autoVerify`, one `pathPrefix` per claimed path) plus the site's `public/.well-known/assetlinks.json` (package + SHA-256 of the app signing key, the previous key and the upload key; never the public debug key).
  - iOS: `ios.associatedDomains` (`applinks:icn.news`) plus the site's `public/.well-known/apple-app-site-association` (Team ID `R3647928BF`).
- Claimed paths (`/chautari/` and the 8 section slugs) live in three places that must agree: `app.json`, the Apple file, and the resolver. A new website section opens the website until an app release claims it.
- Publish the `.well-known` files only after the app version that handles them is live in both stores. Changing `intentFilters` needs a new native build.
- Without the app, room links land on the site's `/chautari/[slug]` page (store badges, `noindex`).

### Chautari (live audio rooms, LiveKit)

- The connection lives in `ActiveRoomProvider` (`src/features/chautari/ActiveRoom.tsx`), not the room screen, so leaving the screen keeps the audio (shown by `MiniRoomBar`). The screen calls `enter`/`leave`.
- `useChautariRoom.ts` turns LiveKit participants into `RoomMember`s. Server-set **metadata** (fixed per join: username, avatar, host) and **attributes** (change live: `hand`, `mod`) are parsed defensively there.
- Pattern: the site API writes the database record first, then updates LiveKit so every client sees it. A raised hand or a moderator appointment is visible because the server sets an attribute, not because the app holds local state.
- Rooms can be `scheduled` (waiting room, Go live by host or assigned moderator), `live`, or `ended`. Times are shown in Kathmandu time (`src/features/chautari/schedule.ts`).
- Room UI components are in `src/components/chautari/`.
- Live chat and applause arrive as LiveKit data packets the **server** sends (topics `chautari.chat` and `chautari.effect`); `useChautariRoom.ts` routes them to `useRoomChat` and `useRoomEffects`. The app never publishes data itself.

### Native-module seams

Some native modules are missing in Expo Go or on web, and importing them at module scope crashes the whole app. They are reached through guarded seams: `src/lib/notifications/module.ts` (expo-notifications), `src/lib/audio/module.ts` (expo-audio, the Chautari clap sound), `src/lib/billing/module.ts` (react-native-purchases), `src/lib/keepAwake/module.ts` (expo-keep-awake: the screen stays on while a connected room screen is in front; development builds keep the screen on everywhere through Expo's own `withDevTools`, so test this on a store build), `src/lib/network/module.ts` (expo-network: a Chautari room shows "reconnecting" the moment the phone loses its network, instead of after LiveKit's ~15 s check-in), and `src/lib/livekit/platform.ts` vs `platform.native.ts` (Metro picks per platform). Keep new uses behind these.

### Push notifications

Device tokens are registered through `SECURITY DEFINER` RPCs (`src/lib/api/pushRegistry.ts`); per-type opt-ins (Chautari, reminders) are columns on the token row and are replayed after every re-registration because re-registering resets them. `src/features/pushNudge/` is the soft-ask flow (tab dot, contextual sheet) that precedes the OS permission prompt.

## The website repo (`../../site/site`)

Next.js 15 (App Router) + Tailwind v4 + Supabase: the public news site at icn.news, the newsroom admin, and every API the app calls with a Clerk session. Commands there: `npm run check` (typecheck + lint + vitest), `npx vitest run tests/<file>`, `npm run dev` (port 3001, `.next-dev`), `npm run serve` (production build on 3000).

Where things are:
- `src/app/api/chautari/*`: rooms (create/end, `[slug]` details, `start`, `mine`), `token` (mints LiveKit join tokens), `hand`, `moderate`, `banner` (resizes uploads with `sharp` into the `chautari-banners` bucket), `discover`, `chat` (live chat), `effect` (applause), `webhook` (LiveKit join, leave and room-finished events).
- `src/app/api/reader/*`: `profile/me`, `profile/signup`, `profile/[username]`, `profile/check-username`, `follows`, `report`.
- `src/lib/moderation/`: the word filter, writing reports, and what a suspension does (`suspend.ts`); `src/lib/reader/suspension.ts`: the suspension check; `src/app/admin/reports/`: the review page.
- `src/lib/chautari/authorize.ts`: **all** Chautari permission rules as pure, unit-tested functions (`decideAccess`, `decideModeration`, `canStartRoom`, `roleAfter`, `decideChatSend`, `canDeleteChat`, `decideRoomEffect`, scheduling rules). Routes only fetch rows and call these. Change rules here and in `tests/chautari-*.test.ts`.
- `src/lib/chautari/session.ts` (`verifiedUserId`: Clerk session from bearer header or cookie), `livekit.ts` (token minting, participant metadata/attributes), `displayName.ts` (names never fall back to a raw `user_…` Clerk id).
- `src/lib/supabase/`: `public.ts` (cookie-free, cached reads), `server.ts` (cookie-bound, admin), `admin.ts` (service role; check the caller's authority in code first). Since 2026-12-03 the site runs on Supabase's new keys under the old variable names: `NEXT_PUBLIC_SUPABASE_ANON_KEY` holds the publishable key (`.env.production`), `SUPABASE_SERVICE_ROLE_KEY` the secret key (droplet `.env`). Legacy keys retire early 2027. `supabase projects api-keys` masks secret keys unless given `--reveal`.
- `src/lib/app/minVersion.ts` (`GET /api/app/version`): the oldest supported app version per platform (`APP_MIN_VERSION_*`) and, when `APP_SUPABASE_URL` + `APP_SUPABASE_PUBLISHABLE_KEY` are set, the database apps read from (public keys only; a secret key is refused rather than sent). Read from `.env` per request: change it and restart, no rebuild.
- `src/lib/media.ts` (on branch `feat/media-domain` until the database move): every stored public-file address is `NEXT_PUBLIC_MEDIA_URL/<bucket>/<path>` (`https://media.icn.news`), never a storage provider's; `media.icn.news` is a block in the droplet's Caddyfile (`infra/livekit/Caddyfile`) forwarding to the current storage.
- `src/lib/rate-limit.ts`: Postgres-backed limits; new public or write endpoints add a rule here.
- `src/lib/chautari/roomAccess.ts`: the reads almost every Chautari route starts with, in one round: `loadRoomAccess` (suspension + room + the caller's participant row, the latter two from one query with the row embedded), `loadRoomWithPeople` (several people's rows), `loadRoomForJoin` (room, caller, occupancy, invited/approved as embedded counts). The database is in **Mumbai** (Supabase `upetbmqcgkqiwaivyjeb`, `ap-south-1`, since 2026-12-02) and the droplet in Bengaluru, ~17 ms apart (it was ~0.4 s per query from Sydney). Independent reads still go in one `Promise.all` (rate limit, suspension, room, names), checked afterwards in the old order, with nothing written until all checks pass. Bookkeeping nobody waits for can run after the reply with Next's `after()` (ending a room marks everyone left that way). How the database was moved, and how to move it again: vault `Deferred work/10` and `12`, Developer Education 35. The old Sydney project (`ahtorfmlyxpknjndeoqo`) is kept running untouched for app versions before 1.3.4 and is not production; the CLI here is linked to Mumbai.
- `supabase/*.sql`: schema and dated migrations for the site and Chautari (e.g. `2026-10-chautari.sql`, `2026-11-chautari-moderators.sql`, `2026-11-chautari-scheduling.sql`). The mobile repo's `supabase/legacy-migrations/` holds the app-owned tables (push tokens, `reader_profiles`, `user_follows`). Both point at the same Supabase project.
- `infra/livekit/`: self-hosting setup for the LiveKit server; the site selects a server through `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`. `infra/livekit/local/` is the laptop copy for the local backend.
- `src/app/(site)/chautari/[slug]/page.tsx`: where a shared room link lands in a browser (the app isn't installed): "Chautari is available in the app" with store badges, `noindex`, no room lookup.
- `public/.well-known/assetlinks.json` and `apple-app-site-association`: the App Links / Universal Links files (see "Links" above). `next.config.ts` serves the Apple file as `application/json`.
- `infra/cron/`: the droplet's scheduled jobs. `icn-cron` (installed at `/usr/local/bin/icn-cron`) calls `https://icn.news/api/cron/<job>` with `CRON_SECRET` from `.env`, retries twice, and logs to `journalctl -t icn-cron`; `icn-site` (installed at `/etc/cron.d/icn-site`) schedules forex (04:00 UTC), timesheets (18:15 UTC), `chautari-unattended` (every minute) and the weekday digest (01:15 UTC = 07:00 NPT, enabled 2026-11-22; it emails every confirmed subscriber, so comment it out to pause). After a 200 each job pings its Better Stack heartbeat (`HEARTBEAT_URL_<JOB>` in `.env`; the digest's is pinged on weekends by `icn-cron --ping digest`). Errors inside jobs and routes go through `reportError` to `ERROR_WEBHOOK_URL` (Slack `#icn-alerts`, set 2026-12-03); Better Stack's 5 uptime monitors post there too (vault Commands, "Monitoring and alerts"). Edit these in the repo, then on the droplet `git pull` as `icn` and re-run `install -m 755|644 <repo file> <path>` as root.

Production is the DigitalOcean droplet, not Vercel. `vercel.json` is a leftover: its crons only ever ran on Vercel and are now replaced by `infra/cron/`. Production is a git clone at `/srv/icn/site`, built as the `icn` user and run by the systemd unit `icn-api`; its secrets are in `/srv/icn/site/.env` (owned by `icn`, mode 600; Next.js reads it at start, the unit sets no env file). Deploy = `git pull --ff-only && npm ci && npm run build` as `icn`, then `systemctl restart icn-api`. Never run git or npm there as root: root-owned files break the next deploy with `EACCES`. When checking secrets there, print names or counts (`grep -c '^NAME=.\+' .env`), never values. **The restart is required:** after a build, the old process still serves pages naming CSS/JS files the build deleted, and the site loses its styling. Redirects never use `request.url` (behind Caddy it is `http://0.0.0.0:3000/…`): use `redirectTo()` from `src/lib/http.ts` (a relative `Location`), or `NEXT_PUBLIC_SITE_URL` when an absolute URL is unavoidable (emails, middleware).

Email: Clerk sends sign-in codes itself. Resend (`RESEND_API_KEY`, `NEWSLETTER_FROM`) only sends the site's newsletter mail (confirmations, unsubscribes, digest). It sends from the office Resend account on the subdomain `mail.icn.news` (moved 2026-11-22; `icn.news` itself is still claimed by the previous developer's account).

Conventions there: route handlers return `{ ok: true, ... }` or `{ ok: false, error, reason }` (the app's API clients branch on `reason`); every Chautari write updates the database before LiveKit; migrations are re-runnable (`if not exists`, `drop … if exists`).

## Backend contracts the app depends on

Behaviour that spans the site repo, Supabase and the app. Change both sides together.

### Map: everything the app calls

| What | Where | Client |
|---|---|---|
| Articles, categories, tags, authors, `article_tags` (reads); `increment_article_views` RPC | Supabase, anon key | `src/lib/api/queries.ts` |
| Story images (resized) | Site `GET /_next/image?url=…&w=…&q=…` (Next.js optimizer on the droplet; widths 32/384/828/1080 must be in the site's `deviceSizes`/`imageSizes`), `Accept: image/webp` | `src/utils/images.ts` (`sizedImageUrl`, `imageSource`) |
| Original image files | `https://media.icn.news/<bucket>/<path>` (Caddy on the droplet forwards to the current storage; older stories still name a Supabase project) | stored addresses |
| Which database to read; minimum version | Site `GET /api/app/version` (public) | `appVersion.ts`, `useAppVersionInfo` |
| Forex | Supabase `forex_rates` (filled by the site's `/api/cron/forex`), falling back to Nepal Rastra Bank's API directly | `forex.ts` |
| NEPSE | YoNEPSE's public JSON on GitHub (raw + Pages mirror); not our backend | `nepse.ts` |
| Newsletter signup, contact desk | Site `POST /api/newsletter`, `POST /api/contact`, falling back to direct inserts into `subscribers` / `contact_messages` | `newsletter.ts` |
| Push tokens and per-type opt-ins | Supabase RPCs | `pushRegistry.ts` |
| Which reader a phone's push token belongs to | Site `POST`/`DELETE /api/reader/push-token` (Clerk bearer) | `readerProfile.ts`, `PushAccountLink.tsx` |
| Reader profiles, follows | Site `/api/reader/*` (Clerk bearer) | `readerProfile.ts` |
| People search, @handle dropdowns | Supabase RPC `search_reader_profiles` (anon key; `supabase/legacy-migrations/20261118_reader_profile_search.sql`) | `readerSearch.ts` |
| Chautari | Site `/api/chautari/*` at `CHAUTARI_API_URL` (Clerk bearer) | `chautari.ts` |
| Reports | Site `POST /api/reader/report` (Clerk bearer) | `readerProfile.ts` |
| Coins: wallet, confirming a purchase | Site `GET /api/reader/wallet`, `POST /api/payments/confirm` (Clerk bearer) | `readerProfile.ts` |
| Buying coins | RevenueCat SDK (`react-native-purchases`), only through `src/lib/billing/` | `billing` |
| Gifts | Site `POST /api/chautari/gift` (Clerk bearer) | `chautari.ts` |
| Host earnings (points, per room, top supporters) | Site `GET /api/reader/earnings` (Clerk bearer) | `readerProfile.ts`, shown on `app/chautari/earn.tsx` |

Site routes the app does **not** use (web or staff only): `ads/*`, `cron/*` (digest, forex, timesheets; guarded by `CRON_SECRET`), `edition`, `market/nepse`, `newsletter/unsubscribe`, `push/subscribe` (Web Push for browsers), `reader/newsletter`, `reader/preferences` (edition stored in Clerk `publicMetadata`), `search`, `track`, and everything under `/admin`.

### Articles (pre-existing)

- Only `status = published` rows are readable with the anon key (RLS). There is no app-side write path for content; the newsroom publishes through the site's `/admin`.
- `title_ne` / `excerpt_ne` exist on some stories; `body_ne` and `search_vector_ne` exist only once `2026-10-nepali-bodies.sql` / `2026-10-nepali-search.sql` are applied. `queries.ts` catches Postgres `42703` (undefined column) and retries without them; keep that fallback when adding columns.
- Search is Postgres websearch over `search_vector`, with a Devanagari `ilike` fallback.
- Images are resized by the site's Next.js optimizer (`/_next/image`), not Supabase's `/render/image/` (billed per original image; replaced in 1.3.5). Our files are recognised on `media.icn.news` (the address stored since the database move: Caddy forwards it to wherever the files live, so storage can move without rewriting data) and on the built-in project's public storage. Third-party heroes are left untouched.

### Chautari

Tables (`site/supabase/2026-10-chautari.sql`, plus the moderators and scheduling migrations): `chautari_rooms` (slug, title, `status` `scheduled|live|ended`, `scheduled_for`, `host_clerk_id`, `max_participants` default 200, `banner_url`, counts), `chautari_participants` (room, Clerk id, role, `left_at`, removal), `chautari_speaker_requests` (raised hands), `chautari_host_entitlements` (who may host), `chautari_messages` (live chat, `site/supabase/2026-11-chautari-chat.sql`).

- **Who may host**: `CHAUTARI_HOSTING` on the site is `open` (default: any signed-in account unless a revoked entitlement row bars them) or `invite` (only accounts with an unrevoked entitlement row). Fails closed if the table can't be read. Refusal is `not_entitled_to_host` (403).
- **Joining** (`POST /token`): verify Clerk session → load room → read the stored role → enforce capacity and removal → mint a short-lived token whose grants come from the role. Refusals carry a `reason` the app branches on: `not_signed_in`, `room_not_found`, `room_ended`, `room_full`, `removed_from_room`, `not_entitled_to_host`, `room_not_started`. Moderation refusals: `not_host`, `room_ended`, `target_is_host`, `target_is_self`, `target_not_in_room`.
- **Presence** (`POST /webhook`, called by LiveKit, signature-verified): `participant_joined` / `participant_left` set `left_at` and counts; `room_finished` ends the room. Handlers set values rather than toggle, because events repeat and arrive out of order. This is what clears readers who force-quit or lose signal.
- **Invites** (`POST /invite` `{ slug, usernames }`, up to 10): host or assigned moderator (`decideInvite`), or anyone in the live room when it has `members_can_invite`; room booked-and-unexpired or live. Invitees are always the caller's own followers with `notify` on, never anyone else. Only readers who follow the caller with `notify` on are invited; the reply lists `invited`, `alreadyInvited`, `notReachable`. One row per person per room in `chautari_invites` (`site/supabase/2026-11-chautari-invites.sql`); its INSERT webhook fires `send-chautari-invite-push`. Rate limited per inviter.
- **Invite-only rooms** (`site/supabase/2026-11-chautari-invite-only.sql`: `chautari_rooms.invite_only`, `members_can_invite`, table `chautari_join_requests`). Still listed (with a lock) and still alert followers. `decideAccess` lets in the host, anyone with a participant row (moderators, and anyone who was in before, including before it was locked), the invited and the approved; anyone else gets `invite_only` (403), and the app shows `AskToJoin`: `POST /join-request { slug }` stores a pending request and sends `join_request` only to the host and moderators in the room; the asker's app polls `GET /join-request?slug=` every 4 s and joins on `approved`/`admitted`. The host's list is `GET`/`POST /rooms/[slug]/requests` (`{ requestId, approve }`), shown as the "asking to join" faces row and `JoinRequestsSheet`. A declined reader can ask again after 10 minutes (`asked_recently`). The lock in the room's top bar and the "Let members invite" switch in the invite sheet call `POST /rooms/settings { slug, inviteOnly?, membersCanInvite? }` (host or assigned moderator, `decideRoomSettings`), which tells every app with a `settings` event. Room events travel on the topic `chautari.room` (`src/features/chautari/roomEvents.ts`).
- **Report and block** are offered on a person (tap them) and on a chat message (long-press it; the ⓘ in the chat explains this). Block is on-device only (`src/lib/storage/chautariBlocks.ts`): it silences that person's audio and hides their chat messages locally. Each block keeps the person's name, @username (not from chat messages, which don't carry one) and picture for Settings → Blocked people (`app/blocked.tsx`), where they can be unblocked; changes go through `blockPerson`/`unblockPerson`, which serialise writes and notify `onBlockedPeopleChange` listeners so an open room follows. Storage key `-v2`; `-v1` (ids only) is migrated on first read. Reports are below, under "Reports, word filter and suspensions".
- **Live chat** (`/api/chautari/chat`, Clerk bearer on every method): `GET ?roomSlug=` returns the last 50 messages oldest first (`{ messages, open }`, rate limited); `POST { roomSlug, text }` needs the writer in the room now (`decideChatSend`; refusals `not_in_room`, `removed_from_room`, `room_ended`, `room_not_started`, plus `empty`/`too_long` for the text, max 300 characters, 12 per 30 s), stores the row, then broadcasts it; `DELETE { roomSlug, messageId }` soft-deletes for the host, a moderator or the author. Messages carry `authorId` (the Clerk id, matching LiveKit identities and the block list). Rows are kept after the room ends; deleted ones keep `deleted_at`/`deleted_by`.
- **Reactions** (`POST /api/chautari/react { roomSlug, reaction, count? }`): anyone in the live room (`decideReaction`, same as chat). Six reactions (`clap heart laugh fire pray wow`; `src/features/chautari/reactions.ts`), silent, nothing stored. The app groups quick taps (`count`, max 5), each person's allowance (a burst of 6, then about one a second) is kept in the site's memory (`reactionRelay.ts`), and the site sends each room's reactions as one batch every 0.4 s on topic `chautari.reaction` with `{ reaction, count, by }` items. Apps show their own taps at once, skip their own echo, and merge the same emoji into one floater with a count (`ReactionLayer`, at most 8 on screen). The silent 👏 reaction is separate from applause below.
- **Applause** (`POST /api/chautari/effect`, host or moderator, plays `assets/sounds/clap.m4a` on every phone): the 👏 button in the room bar, shown to the host and moderators next to the reaction button. Rate limited per caller (6 a minute).
- **Roles** live in `chautari_participants.role`: `host`, `moderator`, `speaker`, `listener`. The host is also recognised from `chautari_rooms.host_clerk_id`. Host, moderator and speaker get `canPublish`.
- **Moderation** (`POST /api/chautari/moderate`, actions `approve_speaker`, `deny_speaker`, `demote_speaker`, `mute`, `remove`, `make_moderator`, `remove_moderator`): allowed for the host or a moderator who is in the room. Nobody can act on the host or on themselves. Moderators have every host control, including ending the room.
- **LiveKit participant fields**, all set by the server: identity is the Clerk user id; name is the resolved display name; metadata is JSON `{ username, avatar, host }` fixed at join; attributes `hand` (set by `POST /hand` with `raised: true`; cleared by the listener with `raised: false`, or when the host or a moderator approves or denies) and `mod` (set by `make_moderator`, also minted into a moderator's token so it survives reconnects). The app reads these in `useChautariRoom.ts`.
- **Names**: `rooms` and `token` resolve the display name from `reader_profiles`, then a cleaned client value, then `"Guest"`. Never a raw `user_…` id.
- **Lifecycle**: `scheduled` → `live` via `POST /rooms/start` (host or an assigned moderator, no need to be present; a conditional update so a double tap starts once) → `ended` via `DELETE /rooms?slug=` (which also cancels a scheduled room, and closes a live one in LiveKit so everyone is disconnected at once: a LiveKit token is only checked on connecting, and before 2026-11-26 ended rooms kept their listeners). The host and moderators get the same choice when leaving: "Leave quietly" (the room carries on, under the 5-minute rule below) or "End room for everyone". `POST /token` refuses a scheduled room with `room_not_started` (409). A booking unstarted 3 h after `scheduled_for` counts as expired: hidden from `discover` and `mine`, reported as `ended` by `GET /rooms/[slug]`, and refused by `start`. A live room that nobody runs (no host or moderator in it) for 5 minutes is ended by the site's `GET /api/cron/chautari-unattended` (every minute from the droplet's cron; rule `shouldCloseUnattended`, needing both the database and LiveKit to agree nobody in charge is there), which also closes the LiveKit room so everyone is disconnected. Just before, it sends a `closing` room event (`reason: unattended`) so apps say why it closed instead of "The host closed the room".
- **Creating a room** (`POST /rooms`): optional `scheduledFor` (5 min to 30 days ahead), `bannerUrl` (must be a URL returned by `POST /banner`, checked against our bucket prefix), `moderators` (up to 3 @usernames, each must have a profile). Pre-assigned moderators are participant rows with `role = moderator` and `left_at` set, so they hold the role without counting as present.
- **Banners** (`POST /banner`): base64 photo in, resized by `sharp` to a 1200×675 JPEG with EXIF stripped, stored in the public `chautari-banners` bucket, public URL out. Rate limited.
- **Listing**: `GET /discover` (public) returns live rooms and unexpired bookings with `bannerUrl`, `hostUsername`, `hostAvatarUrl` and counts. The Chautari tab refetches it the moment a room is created, goes live or ends: a trigger (`site/supabase/2026-11-chautari-live-list.sql`) broadcasts `{ slug, status }` on the public Realtime channel `chautari-rooms` (event `room_status`), which `useLiveRoomUpdates` (mounted once in `BottomNav`, so the tab icon pulses within about a second) listens to while the app is in the foreground, dropping the connection in the background and refetching on return; the 60 s poll stays as the fallback. Each foreground app holds one Supabase Realtime connection. `GET /rooms/[slug]` (public) returns details, host and moderators, plus `canStart` when signed in. `GET /rooms/mine` lists live and scheduled rooms the caller hosts or moderates.
- **Push**: a room changing to `live` (including from `scheduled`) fires `send-chautari-live-push` through the `chautari_rooms` database webhook. It alerts only the host's followers with `notify` on, on phones linked to them with Chautari alerts on. There is no "every room" alert.

### Coins, gifts and the listening log

Phase 1 (testers only); the roadmap and open items are in the vault's `Deferred work/07-chautari-gifts-and-creator-rewards.md`, the concepts in note 29.
- **Switches (all off by default, so this code ships inert).** Site `CHAUTARI_GIFTS=open` turns on gifts, the wallet and everything coin-related in the app: with it unset, `GET /api/reader/wallet` answers `giftsEnabled: false` without reading the coin tables, and the app (`useGiftsEnabled()`) shows no gift button, coins, shop, earnings or supporters. Crediting needs `REVENUECAT_SECRET_API_KEY` + `REVENUECAT_PROJECT_ID` on the site (else the confirm and webhook routes answer 503), buying needs the RevenueCat keys in the app build. Site `CHAUTARI_LISTEN_LOG=on` turns on the listening log (join context and sessions); off, nothing is recorded and presence is unaffected. So the site can be deployed before the coins and listen-log SQL reach production; run the SQL before switching either on.
- **Buying.** Coin packs are consumable store products (`coins_100`, `coins_500`, `coins_1000`) sold through RevenueCat. Screens use only `src/lib/billing` (`BillingProvider`); `revenueCat.ts` is the one file that touches the SDK, so replacing RevenueCat is one file plus a server adapter. Keys: `EXPO_PUBLIC_REVENUECAT_TEST_KEY` (Test Store, development builds only, from `local-backend.env`), `EXPO_PUBLIC_REVENUECAT_IOS_KEY` / `_ANDROID_KEY` (production project). `keys.ts` refuses a Test Store key outside development. `BillingIdentity` (in `_layout.tsx`) logs the buyer in under their Clerk id.
- **Crediting.** Only the server adds coins. After a purchase the app sends the store transaction id to `POST /api/payments/confirm`; the site looks it up at RevenueCat (v2 secret key, read-only: `customer_information:purchases:read` and `project_configuration:products:read`, because purchase records name RevenueCat's `prod…` id, not `coins_500`), checks it belongs to the caller, and credits it. Opening the coin shop may send `{ sync: true }` instead, but only when `src/features/wallet/syncPolicy.ts` says so (a purchase on this phone wasn't confirmed, or a day has passed): the server lists the reader's purchases at RevenueCat, skips those already in `store_purchases` (one query), and credits the rest (the SDK's on-phone purchase history uses `o1_…` ids the REST API can't look up, so the phone never sends those). RevenueCat's webhook (`POST /api/payments/revenuecat`, checked against `REVENUECAT_WEBHOOK_AUTH`) is the backstop and the only path for refunds. Both go through `applyPurchaseEvent` (site `src/lib/payments/`), keyed on the store's transaction id, so a purchase is credited once.
- **Ledger** (site `supabase/2026-11-chautari-coins.sql`, local copy `supabase/migrations/20261125000000_chautari_coins.sql`): `coin_packs` and `gift_catalog` (the server decides coins and prices in coins), `store_purchases`, `chautari_gifts`, append-only double-entry `ledger_transactions` / `ledger_postings`, and `coin_wallets` as the cached balance. All writes go through SQL functions (`credit_store_purchase`, `refund_store_purchase`, `send_gift`, `adjust_coins`) that only the service role can call.
- **Test coins.** Sandbox and Test Store purchases are test coins (the flag comes from the store, never the app). A gift is paid in one kind only; a test gift shows in the room like any other but adds only to the host's `test_points`, never payable.
- **Gifts** (`POST /api/chautari/gift { roomSlug, giftId, requestId }`): anyone in a live room except the host, who receives them (`decideGift`; refusals `gifts_disabled`, `room_ended`, `room_not_started`, `cannot_gift_self`, `removed_from_room`, `not_in_room`; then `insufficient_coins` 402, `gift_unavailable`). `requestId` is a fresh UUID per tap, reused on retry. Off unless the site has `CHAUTARI_GIFTS=open`. Rate limited, failing closed. The server then sends a `chautari.gift` packet (no price, no test flag).
- **Listening log** (site `supabase/2026-11-chautari-listen-log.sql`): `chautari_listen_sessions`, one row per LiveKit connection, written by the LiveKit webhook from its own timestamps; `chautari_join_context` holds what the app sent with its join request (`X-ICN-Install-Id` from `src/lib/storage/installId.ts`, platform, version, `X-ICN-Region` from the phone's region setting). Never in LiveKit metadata. No scoring yet.

### Reports, word filter and suspensions

Tables in `site/supabase/2026-11-reader-safety.sql` (local copy `supabase/migrations/20261124000000_reader_safety.sql`): `reader_reports`, `reader_suspensions`, the `is_reader_suspended()` function, and a `reader_profiles` read policy that hides suspended readers from the anon key (so from `search_reader_profiles` too) but not from staff with `reports:review`.
- **Reporting** (`POST /api/reader/report`, Clerk bearer, 20 an hour): `{ reason, details? }` plus one of `{ messageId, roomSlug }`, `{ reportedClerkId, roomSlug }` or `{ reportedUsername }`. Reasons `abuse | harassment | spam | other` (ids in `src/features/reports/reasons.ts`, must match the site's `reportRules.ts`). The server looks up the evidence itself (message text and time, room title, both usernames) and stores a copy, so it survives deletion. Refusals: `cannot_report_self`, `not_found`, `invalid_reason`, `account_suspended`. The app's two-step `ReportForm` (reason, then "Anything to add?") is used by `PersonSheet`, the chat, and the profile page (`app/user/[username].tsx`, "Report @username").
- **Word filter** (site `src/lib/moderation/wordFilter.ts`, list in `blocklist.ts`): runs at write time on chat messages, room titles and descriptions, usernames, display names and bios. A match is refused with `422 blocked_words` and auto-reported (`source = 'filter'`, matched words in `details`). Whole-word matching after undoing leetspeak, stretched and spaced-out letters; ambiguous words (caste names, news vocabulary, double meanings) are deliberately not listed.
- **Suspensions**: decided by staff on the site's `/admin/reports` (capability `reports:review`), which lists reports with filters (status, source, reason, context, reader) and a per-person summary. Suspending ends the reader's rooms, removes them from live ones, hides their profile, chat history, hosted rooms and moderator listings, and marks their open reports actioned; it can be lifted. Every interactive site route calls `refuseIfSuspended` (`site/src/lib/reader/suspension.ts`) and answers `403 account_suspended` with a message carrying the reason and the appeal address; new interactive routes must do the same. Reading stays open. `GET /profile/me` also returns `suspension: { message, since } | null`.

### Reader profiles and follows (`/api/reader/*`)

- `GET /profile/me` returns **404 `profile_missing`** for a signed-in reader with no row. The app's signup gate depends on that 404; don't change it to `200` with `null`.
- `POST /profile/signup` creates the row; `409` with `username_taken` or `profile_exists`. `PATCH /profile/me` accepts only `display_name`, `bio`, `avatar_url`: usernames are immutable.
- The username rule (`^[a-z0-9_]{3,30}$` plus a reserved list) exists in three places that must agree: the database check constraint, `site/src/lib/reader/profile.ts`, and the app's `src/features/profile/validators.ts`.
- `POST /profile/check-username` and `GET /profile/[username]` are public (the first is rate limited). `GET /profile/[username]/follow-status` is public with optional auth: `{ is_following, follower_count, is_self }`.
- `POST /follows` `{ followee_username }` and `DELETE /follows/[username]` are idempotent and return the new `follower_count`; following yourself is `409`.
- `PATCH /follows/[username]` `{ notify }` sets `user_follows.notify`: whether the follower hears about that reader's Chautari rooms (went live, invited you). `404 not_following` if there is no edge. `follow-status` returns `notify`. The app asks right after a follow (`FollowAlertPrompt`); the per-person switch is on the profile.
- `reader_profiles` and `user_follows` allow public `select` and no client writes: all writes use the service role after the Clerk check.

### Newsletter and contact (pre-existing)

- Signup is double opt-in and answers identically whether the address is new, pending or already subscribed (no "you're already on the list" oracle). Without a Resend key the site stores the signup and says no email was sent.
- Contact/tip messages are stored in `contact_messages`; with no database the site returns a prefilled `mailto:` instead.

### Push (this repo's `supabase/`)

- News (`send-breaking-push`, named before "All news" existed; the webhook on `articles` INSERT and UPDATE calls that URL) sends to two audiences that never overlap: phones with `all_news_enabled` get every story published in the last 24 h, once (claimed in `mobile_news_push_log`; a breaking story is styled as breaking); phones with `breaking_enabled` and not `all_news_enabled` get breaking stories, once (claimed in `mobile_push_log`). So an All news reader gets one push per story, never a second for breaking. Its decisions are in `plan.ts`, tested from `tests/newsPushPlan.test.ts`. In the app, the Breaking switch shows as included while All news is on and keeps its stored value for when All news goes off. The push opens the story. Browsers get the same story through the site's separate Web Push (`push_subscriptions`, VAPID), which the app does not use. As of 2026-11-17 the droplet's `.env` has no VAPID keys, so browser push likely isn't sending.
- `mobile_push_tokens` is written only through RPCs (`register_push_token`, `unregister_push_token`, `set_breaking_push_preference`, `set_all_news_push_preference`, `set_chautari_push_preference`, `set_reminder_push_preference`); the anon key cannot read the list. Breaking news, all news, Chautari and reminders are separate opt-ins (`breaking_enabled`, `all_news_enabled`, `chautari_enabled`, `reminders_enabled`; all news covers breaking); the token row exists while any is on. `clerk_user_id` (set only by the site's `/api/reader/push-token`) is how alerts about people reach one reader's phones; the app links after each registration and unlinks before sign-out.
- Each sender dedupes by inserting into a log table keyed on what it notifies about (`mobile_push_log.article_id`, `chautari_push_log.room_id`, `reminder_push_log.sent_on`), and authenticates callers with the `x-webhook-secret` header against its `WEBHOOK_SECRET`. That secret is one project-wide Supabase secret shared by every sender; deploying a function never asks for it and keeps it. Supabase won't show it again, but its value is in plain text in each webhook's HTTP headers and in the `reminder-push` cron command. Rotating it means updating every webhook and the cron job in the same sitting.
- The senders get their key from `supabase/functions/_shared/serviceKey.ts`: the default key in `SUPABASE_SECRET_KEYS` (injected as JSON by Supabase), falling back to the legacy `SUPABASE_SERVICE_ROLE_KEY` only when that variable is missing (the local runtime doesn't set it).
- `supabase functions deploy <name> --no-verify-jwt` replaces a function in place under the same URL, so existing webhooks and the cron job pick up new code without being touched. Only a new function needs a new webhook. Run its SQL first.
- `send-reminder-push` is called by `pg_cron` (job `reminder-push`, Tue/Thu/Sat 02:15 UTC = 08:00 NPT), not by a webhook. It skips phones seen in the last 3 days (`last_seen_at`, refreshed on launch and on returning to the app, at most every 12 h) or reminded in the last 4 (`last_reminded_at`).
- `send-chautari-invite-push` is triggered by a webhook on `chautari_invites` INSERT; it claims the row via `notified_at`.
- Look: Android uses `assets/notification-icon.png` (white-on-transparent logo) and `notification-large-icon.png`, set in the `expo-notifications` plugin in `app.json` (native: needs a new build). iOS always shows the app icon. Senders add `richContent.image` (story hero, room banner), `subtitle`, `threadId` and `ttl`.

## Testing constraints

- Vitest runs in `node`; add `// @vitest-environment jsdom` for tests that render providers with `react-dom`.
- Vitest cannot parse `react-native`'s source. A module that imports `react-native` can't be imported in a test: mock it (`vi.mock`, with shared values via `vi.hoisted`) or move the pure logic into a React-free file (e.g. `src/lib/notifications/path.ts`).
- Tests cover data, parsing, state machines and API clients; there is no React Native component renderer configured.

## Lint rules that are enforced

The React hooks lint rules fail the build, not just warn: no reading `ref.current` during render (create `Animated.Value`s with `useMemo`), no impure calls like `Date.now()` in render, no synchronous `setState` in an effect body, and all hooks before any early return.
