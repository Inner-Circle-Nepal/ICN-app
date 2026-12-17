---
covers-app: supabase/migrations/20261205000000_reader_posts.sql
covers-site: src/lib/reader/posts.ts, src/lib/reader/postViews.ts, src/app/api/reader/posts/**, src/app/api/reader/feed/**, src/app/api/reader/profile/*/posts/**, supabase/2026-12-reader-posts.sql
---

# Contract: reader posts

### Reader posts (site branch `feat/posts`, not in production yet)

Version 1, decided 2026-12-04. Rules in the site's `src/lib/reader/posts.ts` (pure, tested), views in `postViews.ts`; SQL `site/supabase/2026-12-reader-posts.sql` (local copy `supabase/migrations/20261205000000_reader_posts.sql`). Vault: Deferred work 15.
- **What a post holds** (`kind`): `text` (up to 500 characters, counted as Postgres counts them, with up to 4 photos), `story` (one of our stories as a card, with an optional comment; no photos), or `recording` (made by the database when a host publishes a recording, removed when they withdraw or delete it; deleting the post also withdraws the recording). Public; no editing, only delete; newest first, no ranking; no likes, comments or notifications yet.
- **Photos**: `POST /api/reader/posts/photos { image }` (base64) resizes to fit 1600 × 1600 with EXIF dropped and answers `{ path, url, width, height }` (refused with `too_large`, 413, when the upload is too big); the post is then created with the `path`s. Paths are `<author>/<uuid>_<w>x<h>.jpg` in the public `reader-post-photos` bucket (served as `media.icn.news/reader-post-photos/…`, which needs a Caddy line in production); a post may only use its author's, and only ones still in the bucket (else `bad_photo`).
- **Create** `POST /api/reader/posts { body?, photos?, articleId? }` → `201 { post }`. Refusals (`reason`): `empty_post`, `too_long`, `too_many_photos`, `bad_photo`, `story_with_photos` (422), `bad_story` (404: not a published story), `profile_missing` (409), `blocked_words` (422, word filter, auto-reported), `account_suspended`, rate limits (20 posts an hour, 40 photos an hour).
- **Delete** `DELETE /api/reader/posts/[id]`: the author only, else `post_not_found`. The row stays (`deleted_reason`); photos are deleted unless the post was reported or another live post shows them.
- **Read**: `GET /api/reader/profile/[username]/posts?cursor=` (public; `mine: true` on the viewer's own) and `GET /api/reader/feed?cursor=` (posts by people you follow, never your own, plus on the first page their live and booked rooms, never a suspended host's; following nobody → `{ following: 0, suggestions }`). Both page with an opaque `nextCursor`. A post view: `{ id, kind, createdAt, author, body, photos: [{ url, width, height }], story: { available, … } | null, recording: { title, durationMs, recordedAt } | null, mine }`. A story taken down later shows `story: { available: false }`. A recording post plays through `GET /api/reader/posts/[id]/audio` → `{ audioUrl }` (signed, 6 h).
- **Moderation**: suspended authors' posts vanish from every read (in SQL); reports take `{ reason, details?, postId }` (context `post`, evidence copied: words, photos, story, recording); staff see them on `/admin/reports`.
- **Deploy order**: SQL first (the admin reports page reads `post_snapshot`), then the site, then a Caddy line for the photo bucket.
