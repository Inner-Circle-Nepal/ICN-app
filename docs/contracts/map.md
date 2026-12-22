---
covers-app: src/lib/api/**
covers-site: src/app/api/**
---

# Contract map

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
| A reader's own followers and following lists (not deployed yet) | Site `GET /api/reader/profile/[username]/followers`, `GET /api/reader/profile/[username]/following` (Clerk bearer, owner only) | `readerProfile.ts` (`getFollowList`), `useFollowList.ts` |
| People search, @handle dropdowns | Supabase RPC `search_reader_profiles` (anon key; `supabase/legacy-migrations/20261118_reader_profile_search.sql`) | `readerSearch.ts` |
| Chautari | Site `/api/chautari/*` at `CHAUTARI_API_URL` (Clerk bearer) | `chautari.ts` |
| Reports | Site `POST /api/reader/report` (Clerk bearer) | `readerProfile.ts` |
| Coins: wallet, confirming a purchase | Site `GET /api/reader/wallet`, `POST /api/payments/confirm` (Clerk bearer) | `readerProfile.ts` |
| Buying coins | RevenueCat SDK (`react-native-purchases`), only through `src/lib/billing/` | `billing` |
| Gifts | Site `POST /api/chautari/gift` (Clerk bearer) | `chautari.ts` |
| A room's supporters; for its host, the gift timeline and totals | Site `GET /api/chautari/rooms/[slug]/gifts` (Clerk bearer) | `chautari.ts` (`getRoomSupporters`), `useRoomSupporters` |
| Host earnings (points, per room, top supporters) | Site `GET /api/reader/earnings` (Clerk bearer) | `readerProfile.ts`, shown on `app/chautari/earn.tsx` |
| Recording: start/stop, stage consent (not deployed yet) | Site `POST /api/chautari/recording`, `/recording-consent` (Clerk bearer) | `chautari.ts` (`setRecording`, `setRecordingConsent`; consent also goes with `setHandRaised`) |
| The host's recordings: list, play, share, publish, delete (not deployed yet) | Site `/api/reader/recordings`, `/api/reader/recordings/[id]` (Clerk bearer) | `readerProfile.ts` (`getMyRecordings`, `getMyRecording`, `setRecordingVisibility`, `deleteMyRecording`), `useRecordings.ts` |
| A recording's audio, when kept on the droplet (not deployed yet) | Site `GET /api/recordings/file/[name]` (signed link, never built by the app) | the `audioUrl` other routes return |
| A shared recording (not deployed yet) | Site `GET /api/recordings/shared/[token]` (public) | `readerProfile.ts` (`getSharedRecording`), `useRecordings.ts` (`useSharedRecording`) |
| Posts: photo upload, create, delete (not deployed yet) | Site `POST /api/reader/posts/photos`, `POST /api/reader/posts`, `DELETE /api/reader/posts/[id]` (Clerk bearer) | `posts.ts` (`uploadPostPhoto`, `createPost`, `deletePost`), `usePosts.ts` |
| A reader's posts; playing a recording post (not deployed yet) | Site `GET /api/reader/profile/[username]/posts` (public, optional bearer for `mine`), `GET /api/reader/posts/[id]/audio` (public) | `posts.ts` (`getProfilePosts`, `getPostAudio`), `usePosts.ts` (`useProfilePosts`) |
| The Following feed (not deployed yet) | Site `GET /api/reader/feed` (Clerk bearer) | `posts.ts` (`getFeed`), `usePosts.ts` (`useFeed`) |

Site routes the app does **not** use (web or staff only): `/api/ads/click`, `/api/ads/impression`, `/api/cron/digest`, `/api/cron/forex`, `/api/cron/timesheets` (the cron routes are guarded by `CRON_SECRET`; the Chautari ones are in their contracts), `/api/edition`, `/api/market/nepse`, `/api/newsletter/unsubscribe`, `/api/og` (share images for web pages), `/api/push/subscribe` (Web Push for browsers), `/api/reader/newsletter`, `/api/reader/preferences` (edition stored in Clerk `publicMetadata`), `/api/search`, `/api/track`, and everything under `/admin`.
