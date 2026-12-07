---
covers-app: supabase/functions/**, src/lib/api/pushRegistry.ts, src/lib/notifications/**, src/features/pushNudge/**
covers-site: src/app/api/reader/push-token/**, src/lib/push/**
---

# Contract: push

### Push notifications

Device tokens are registered through `SECURITY DEFINER` RPCs (`src/lib/api/pushRegistry.ts`); per-type opt-ins (Chautari, reminders) are columns on the token row and are replayed after every re-registration because re-registering resets them. `src/features/pushNudge/` is the soft-ask flow (tab dot, contextual sheet) that precedes the OS permission prompt.

### Push (this repo's `supabase/`)

- News (`send-breaking-push`, named before "All news" existed; the webhook on `articles` INSERT and UPDATE calls that URL) sends to two audiences that never overlap: phones with `all_news_enabled` get every story published in the last 24 h, once (claimed in `mobile_news_push_log`; a breaking story is styled as breaking); phones with `breaking_enabled` and not `all_news_enabled` get breaking stories, once (claimed in `mobile_push_log`). So an All news reader gets one push per story, never a second for breaking. Its decisions are in `plan.ts`, tested from `tests/newsPushPlan.test.ts`. In the app, the Breaking switch shows as included while All news is on and keeps its stored value for when All news goes off. The push opens the story. Browsers get the same story through the site's separate Web Push (`push_subscriptions`, VAPID), which the app does not use. As of 2026-11-17 the droplet's `.env` has no VAPID keys, so browser push likely isn't sending.
- `mobile_push_tokens` is written only through RPCs (`register_push_token`, `unregister_push_token`, `set_breaking_push_preference`, `set_all_news_push_preference`, `set_chautari_push_preference`, `set_reminder_push_preference`); the anon key cannot read the list. Breaking news, all news, Chautari and reminders are separate opt-ins (`breaking_enabled`, `all_news_enabled`, `chautari_enabled`, `reminders_enabled`; all news covers breaking); the token row exists while any is on. `clerk_user_id` (set only by the site's `/api/reader/push-token`) is how alerts about people reach one reader's phones; the app links after each registration and unlinks before sign-out.
- Each sender dedupes by inserting into a log table keyed on what it notifies about (`mobile_push_log.article_id`, `chautari_push_log.room_id`, `reminder_push_log.sent_on`), and authenticates callers with the `x-webhook-secret` header against its `WEBHOOK_SECRET`. That secret is one project-wide Supabase secret shared by every sender; deploying a function never asks for it and keeps it. Supabase won't show it again, but its value is in plain text in each webhook's HTTP headers and in the `reminder-push` cron command. Rotating it means updating every webhook and the cron job in the same sitting.
- The senders get their key from `supabase/functions/_shared/serviceKey.ts`: the default key in `SUPABASE_SECRET_KEYS` (injected as JSON by Supabase), falling back to the legacy `SUPABASE_SERVICE_ROLE_KEY` only when that variable is missing (the local runtime doesn't set it).
- `supabase functions deploy <name> --no-verify-jwt` replaces a function in place under the same URL, so existing webhooks and the cron job pick up new code without being touched. Only a new function needs a new webhook. Run its SQL first.
- `send-reminder-push` is called by `pg_cron` (job `reminder-push`, Tue/Thu/Sat 02:15 UTC = 08:00 NPT), not by a webhook. It skips phones seen in the last 3 days (`last_seen_at`, refreshed on launch and on returning to the app, at most every 12 h) or reminded in the last 4 (`last_reminded_at`).
- `send-chautari-invite-push` is triggered by a webhook on `chautari_invites` INSERT; it claims the row via `notified_at`.
- Look: Android uses `assets/notification-icon.png` (white-on-transparent logo) and `notification-large-icon.png`, set in the `expo-notifications` plugin in `app.json` (native: needs a new build). iOS always shows the app icon. Senders add `richContent.image` (story hero, room banner), `subtitle`, `threadId` and `ttl`.
