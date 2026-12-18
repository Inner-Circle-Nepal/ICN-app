---
covers-app: src/lib/api/readerProfile.ts, src/lib/api/readerSearch.ts, src/features/profile/**, app/profile*, app/user/**
covers-site: src/app/api/reader/profile/**, src/app/api/reader/follows/**, src/lib/reader/profile.ts
---

# Contract: reader profiles and follows

### Reader profiles and follows (`/api/reader/*`)

- `GET /profile/me` returns **404 `profile_missing`** for a signed-in reader with no row. The app's signup gate depends on that 404; don't change it to `200` with `null`.
- `POST /profile/signup` creates the row; `409` with `username_taken` or `profile_exists`. `PATCH /profile/me` accepts only `display_name`, `bio`, `avatar_url`: usernames are immutable.
- Field errors are `422`: `username_required`, `username_invalid`, `username_reserved` (signup; `check-username` answers the same reasons as `200 { available: false, reason }`), `display_name_required`, `display_name_too_long` (over 60), `bio_invalid`, `bio_too_long` (over 240), `avatar_invalid` (only https Clerk image addresses), and `empty_patch` (a `PATCH` with none of the three fields).
- The username rule (`^[a-z0-9_]{3,30}$` plus a reserved list) exists in three places that must agree: the database check constraint, `site/src/lib/reader/profile.ts`, and the app's `src/features/profile/validators.ts`.
- `POST /profile/check-username` and `GET /profile/[username]` are public (the first is rate limited). `GET /profile/[username]/follow-status` is public with optional auth: `{ is_following, follower_count, is_self }`. Both answer `404 profile_not_found` for an unknown or suspended reader. A reader's posts (`GET /profile/[username]/posts`, site `feat/posts`) are in `posts.md`; that route's 404 reason is `not_found`. The host's own recordings (`/api/reader/recordings`, client also in `readerProfile.ts`) are in `recordings.md`.
- `POST /follows` `{ followee_username }` and `DELETE /follows/[username]` are idempotent and return the new `follower_count`; following yourself is `409 self_follow`. Refusals: `followee_not_found` (404; also for a suspended reader), `follower_profile_missing` (422: the caller hasn't finished signup).
- `PATCH /follows/[username]` `{ notify }` sets `user_follows.notify`: whether the follower hears about that reader's Chautari rooms (went live, invited you). `404 not_following` if there is no edge. `follow-status` returns `notify`. The app asks right after a follow (`FollowAlertPrompt`); the per-person switch is on the profile.
- `reader_profiles` and `user_follows` allow public `select` and no client writes: all writes use the service role after the Clerk check.
