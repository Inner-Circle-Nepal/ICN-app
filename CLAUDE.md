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
                           # hands: hand <slug> <bot> [off] (a bot in the room raises or lowers a hand, as the site's hand route does) | stage <slug> <username> [off]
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

## Parallel sessions and shared resources

Three Claude Code sessions work on ICN, each started in its own fixed git worktree (`icn-agents` opens all three in kitty tabs): **Agent-1-UI** in `../ICN-app-ui`, **Agent-2-Backend** in `../ICN-app-backend` (editing the site in `../../site/site-backend`), and **Agent-3-Coordinator** in this main folder on `main`. A task is a new branch inside the agent's own worktree (`git switch -c feat/<task> main`), not a new worktree. The session-start hook (`icn-context`, `~/Desktop/ICN/tools/`) tells each session which agent it is and gives it its handoff and current task. Things that exist only once are queued by `icn-lock` (`~/Desktop/ICN/tools/icn-lock`) through the hooks in `.claude/settings.json`:
- `phone`: the phone, adb and Metro (port 8081).
- `site`: the local site server on port 3001, the one the phone and LiveKit's webhooks reach (`npm run dev`). A session can run its own site server on another port without a lock (`npx next dev -H 0.0.0.0 -p 3002` in its site worktree) for curl and unit work; LiveKit's webhooks don't reach it.
- `backend`: changes to the shared local backend's state (`supabase start`/`stop`/`db reset`/`migration up`, stopping or restarting the Supabase or LiveKit containers, the recording test, `bots sweep`). Using the running backend (queries, curl, bots in your own rooms) needs no lock. A backend change is refused while another session holds `phone`, because a phone test depends on the backend staying as it is.
- `droplet`: ssh/scp/rsync to `icn`.
- `vault`: writes to the shared parts of the notes vault (released at the end of each turn). An agent's own vault folder is not locked.
- `git-main`: merging and pushing (released at the end of each turn).

Rules:
- If a hook refuses a command because a resource is in use, don't work around it (no other port, no second Metro, no rephrased command): run `icn-lock wait <resource>` with `run_in_background`, carry on with work that doesn't need it, and tell the user if nothing else is left.
- If a refusal, or a background `icn-lock wait` ending with exit code 3, says **DEADLOCK**: tell the user straight away which sessions (by folder) hold and wait for what, and ask which should give way. Don't release anything on your own. Restart the wait in the background and carry on. If the user tells this session to give way: stop what it started for the resource (Metro, bots, servers), `icn-lock release <resource>`, keep waiting; using it later takes it again.
- Before a phone test the user will spend a while on, `icn-lock take phone "<what>"` (and `site`, if the test needs the 3001 server from your branch). That hold, and starting Metro or the dev server on 3001, lasts until released (one-off commands lapse after 10 min unused). When done, stop the Metro and servers this session started, then `icn-lock release phone` (and `site`). Same for `droplet`. `icn-lock status` shows who holds what, and any deadlock.
- Avoid merge conflicts by owning files, not by luck: only one session at a time changes `CLAUDE.md`, `package.json`/`package-lock.json` (`npx expo install`), `app/_layout.tsx`, `src/theme/`, `useChautariRoom.ts`, or the site's `authorize.ts`. Merge small branches into `main` often.
- Vault note: `Commands/Parallel Claude Code sessions.md`.

## Notes vault (Obsidian)

`/home/setobagh/Desktop/ICN/ProjectInfo/ICN-app/` is the project's Obsidian vault, outside both repos and part of the working routine:
- `PROTOCOL.md`: how the three agents use the vault. The session-start hook puts it in your context, with your `HANDOFF.md` and current task; follow it.
- `Agent-1-UI/`, `Agent-2-Backend/`: each agent's `CurrentWork/` (one task file per task, fixed headings), `CompletedWork/`, `HANDOFF.md` and `INBOX.md`.
- `Agent-3-Coordinator/BiggerPIcture/`: the global context, written only by the coordinator: `Categories.md`, `Roadmap.md`, and `Completed/<Category>/` and `Deferred/<Category>/` (finished and postponed work, split from completed task files). Read it through `icn-context related <Category>` and `icn-context deferred [Category]` before starting work in an area.
- `Commands/`: command references (indexed in `00-README.md`).
- `Dev_Only/` (Developer Education notes, `Feature Requests.md`, the handover reference) is the user's: don't read it. Write there only when the user asks: a Developer Education note is generalised lessons and why, not a changelog of edits, with a short command table at the end; a shipped feature request is struck through.
- `Archive/` holds the old notes (`Deferred work/`, `Where we left off/`, `Past Tasks/`, `Today.md`, `Work plan and lanes.md`), all migrated into `BiggerPIcture/`; `Archive/MIGRATION.md` maps each old section to its new file. Don't write there.

Never write secrets or personal email addresses there.

Do not remove the `typescript` override in `package.json` (see README: it keeps `npm ci` working on the EAS image).

## Architecture

### Our backends, and which one to call

Outside data feeds (Nepal Rastra Bank forex, YoNEPSE market data) are listed in the map under "Backend contracts".

- **Supabase (anon key)**, `src/lib/api/supabase.ts` / `queries.ts`: public reads (articles, categories, tags, forex) protected by RLS, and the push-token RPCs. Never put a service-role key in the app.
- **Website API**, the sibling Next.js repo at `../../site/site` (deployed to a DigitalOcean droplet, not Vercel). Calls that need to know *who* the reader is send a Clerk session as `Authorization: Bearer`. Some routes are public (Chautari `discover` and room details, public profiles, newsletter, contact).
  - `/api/chautari/*` via `CHAUTARI_API_URL` (`https://api.icn.news`, `src/lib/api/chautari.ts`): rooms, join tokens, hands, moderation, banners, scheduling.
  - `/api/reader/*`, `/api/newsletter`, `/api/contact` via `SITE_URL` (`https://icn.news`, `readerProfile.ts`, `newsletter.ts`): profiles (including other readers' public profiles), follows, newsletter, contact desk.
  Since the migration off GoDaddy, both addresses reach the same Next.js process on the droplet. They stay separate variables so Chautari could move to its own host later; the comment in `src/constants/config.ts` describes that intended split, not today's setup.
  The server decides permissions; the app only displays them. Many features need a change in both repos.
- **Supabase Edge Functions + SQL** in `supabase/`: push senders (`send-breaking-push`, `send-chautari-live-push`, `send-reminder-push`) triggered by database webhooks or `pg_cron`. Production schema changes (here and in the site repo's `supabase/`) are still applied by hand in the Supabase SQL editor; there is no migration runner against production. This repo's hand-applied history is in `supabase/legacy-migrations/`; `supabase/migrations/` holds only the baseline dump the local stack is built from. When you change production's schema, add a new migration file here too so the local copy keeps up. Deploy order is always database → site → app.
- Never run `supabase db reset` or `db push` with `--linked`/`--remote`: production's migration history is empty, and production schema changes are still applied by hand.

## Testing constraints

- Vitest runs in `node`; add `// @vitest-environment jsdom` for tests that render providers with `react-dom`.
- Vitest cannot parse `react-native`'s source. A module that imports `react-native` can't be imported in a test: mock it (`vi.mock`, with shared values via `vi.hoisted`) or move the pure logic into a React-free file (e.g. `src/lib/notifications/path.ts`).
- Tests cover data, parsing, state machines and API clients; there is no React Native component renderer configured.

## Lint rules that are enforced

The React hooks lint rules fail the build, not just warn: no reading `ref.current` during render (create `Animated.Value`s with `useMemo`), no impure calls like `Date.now()` in render, no synchronous `setState` in an effect body, and all hooks before any early return.

## Where the details are

Rules and backend contracts live in `docs/`. `icn-context` loads the ones a session needs: some at session start for its agent, the rest the first time the session touches a file they cover (each file's `covers-…` lines say which). Open one yourself when you need it sooner.

| File | Holds |
|---|---|
| `docs/rules/app-ui.md` | identity and sign-in, navigation, feedback, motion, native-module seams |
| `docs/rules/site-repo.md` | the website repo: where things are, production, deploys, conventions |
| `docs/rules/local-backend.md` | the backend copy on this laptop |
| `docs/rules/builds.md` | EAS, release branches, Android builds, store uploads |
| `docs/rules/links.md` | App Links, Universal Links, notification taps |
| `docs/contracts/map.md` | everything the app calls, and the site routes it doesn't |
| `docs/contracts/reading.md` | articles, which database the app reads, newsletter, contact |
| `docs/contracts/chautari.md` | Chautari rooms, on the app side and the server side |
| `docs/contracts/recordings.md` | Chautari recordings |
| `docs/contracts/coins.md` | coins, gifts, the listening log |
| `docs/contracts/reports.md` | reports, word filter, suspensions |
| `docs/contracts/posts.md` | reader posts and the Following feed |
| `docs/contracts/profiles.md` | reader profiles and follows |
| `docs/contracts/push.md` | push senders, tokens, opt-ins |
