---
covers-app: src/features/reports/**
covers-site: src/lib/moderation/**, src/lib/reader/suspension.ts, src/app/api/reader/report/**, src/app/admin/reports/**, supabase/2026-11-reader-safety.sql
---

# Contract: reports, word filter and suspensions

### Reports, word filter and suspensions

Tables in `site/supabase/2026-11-reader-safety.sql` (local copy `supabase/migrations/20261124000000_reader_safety.sql`): `reader_reports`, `reader_suspensions`, the `is_reader_suspended()` function, and a `reader_profiles` read policy that hides suspended readers from the anon key (so from `search_reader_profiles` too) but not from staff with `reports:review`.
- **Reporting** (`POST /api/reader/report`, Clerk bearer, 20 an hour): `{ reason, details? }` plus one of `{ messageId, roomSlug }`, `{ reportedClerkId, roomSlug }` or `{ reportedUsername }`. Reasons `abuse | harassment | spam | other` (ids in `src/features/reports/reasons.ts`, must match the site's `reportRules.ts`). The server looks up the evidence itself (message text and time, room title, both usernames) and stores a copy, so it survives deletion. Refusals: `cannot_report_self`, `not_found`, `invalid_reason`, `account_suspended`. The app's two-step `ReportForm` (reason, then "Anything to add?") is used by `PersonSheet`, the chat, and the profile page (`app/user/[username].tsx`, "Report @username").
- **Word filter** (site `src/lib/moderation/wordFilter.ts`, list in `blocklist.ts`): runs at write time on chat messages, room titles and descriptions, usernames, display names and bios. A match is refused with `422 blocked_words` and auto-reported (`source = 'filter'`, matched words in `details`). Whole-word matching after undoing leetspeak, stretched and spaced-out letters; ambiguous words (caste names, news vocabulary, double meanings) are deliberately not listed.
- **Suspensions**: decided by staff on the site's `/admin/reports` (capability `reports:review`), which lists reports with filters (status, source, reason, context, reader) and a per-person summary. Suspending ends the reader's rooms, removes them from live ones, hides their profile, chat history, hosted rooms and moderator listings, and marks their open reports actioned; it can be lifted. Every interactive site route calls `refuseIfSuspended` (`site/src/lib/reader/suspension.ts`) and answers `403 account_suspended` with a message carrying the reason and the appeal address; new interactive routes must do the same. Reading stays open. `GET /profile/me` also returns `suspension: { message, since } | null`.
