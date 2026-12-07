---
covers-app: src/lib/api/queries.ts, src/lib/api/supabase.ts, src/lib/api/backendConfig.ts, src/lib/api/appVersion.ts, src/lib/api/newsletter.ts, src/features/appUpdate/**, src/lib/storage/backendConfig.ts, src/utils/images.ts
covers-site: src/lib/app/**, src/app/api/app/**, src/app/api/newsletter/**, src/app/api/contact/**
---

# Contract: reading (articles, which database, newsletter, contact)

  - **Which project** is decided by the site, not the build (from 1.3.5): `GET /api/app/version` may carry `supabase: { url, key }` (site settings `APP_SUPABASE_URL` / `APP_SUPABASE_PUBLISHABLE_KEY`). `BackendSync` (`src/features/appUpdate/`) applies it, `src/lib/storage/backendConfig.ts` remembers it, and `app/_layout.tsx` waits for the remembered one (with the fonts) before any screen reads. The built-in `EXPO_PUBLIC_SUPABASE_*` values are only the fallback. `src/lib/api/backendConfig.ts` accepts only https on `*.supabase.co` or `icn.news` and public keys (publishable or `anon` JWT); development builds also accept the laptop's local Supabase. A switch rebuilds the client (`getPublicSupabase()` is called per request, so callers follow), resubscribes Realtime (`useLiveRoomUpdates` watches `onBackendChange`), refetches every query and re-registers the push token. The site saying nothing keeps the current project; rolling back means naming the old one. This is how the database moves without a forced update (history: `icn-context related Database`, and `"Infrastructure & Ops"` for the resilience plan).
### Articles (pre-existing)

- Only `status = published` rows are readable with the anon key (RLS). There is no app-side write path for content; the newsroom publishes through the site's `/admin`.
- `title_ne` / `excerpt_ne` exist on some stories; `body_ne` and `search_vector_ne` exist only once `2026-10-nepali-bodies.sql` / `2026-10-nepali-search.sql` are applied. `queries.ts` catches Postgres `42703` (undefined column) and retries without them; keep that fallback when adding columns.
- Search is Postgres websearch over `search_vector`, with a Devanagari `ilike` fallback.
- Images are resized by the site's Next.js optimizer (`/_next/image`), not Supabase's `/render/image/` (billed per original image; replaced in 1.3.5). Our files are recognised on `media.icn.news` (the address stored since the database move: Caddy forwards it to wherever the files live, so storage can move without rewriting data) and on the built-in project's public storage. Third-party heroes are left untouched.

### Newsletter and contact (pre-existing)

- Signup is double opt-in and answers identically whether the address is new, pending or already subscribed (no "you're already on the list" oracle). Without a Resend key the site stores the signup and says no email was sent.
- Contact/tip messages are stored in `contact_messages`; with no database the site returns a prefilled `mailto:` instead.
