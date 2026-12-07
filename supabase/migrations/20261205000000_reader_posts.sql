-- ============================================================================
--  INNER CIRCLE NEPAL — Reader posts (version 1)
-- ============================================================================
--  Copy of the site repo's supabase/2026-12-reader-posts.sql, so the local
--  stack has the tables. Production applies the site file by hand.
--
--  Run once in the Supabase SQL editor, after 2026-11-reader-safety.sql and
--  2026-12-chautari-recordings.sql. Idempotent: safe to re-run.
--
--  Decided 2026-12-04. A post is public and holds one of:
--    - text (up to 500 characters) with up to 4 photos,
--    - one of our stories as a card, with the writer's comment,
--    - a published Chautari recording (made automatically when the host
--      publishes it, removed when they withdraw it: see the trigger below).
--  No editing, only deleting (edits muddle reports). Newest first, no
--  ranking. No likes, comments or notifications yet.
--
--  Written only by the site (service role) after its checks: the word filter
--  on text, a rate limit, suspension. RLS is on with no policies; the site's
--  routes read through the functions below, which hide suspended authors.
-- ============================================================================

create table if not exists public.reader_posts (
  id              uuid primary key default gen_random_uuid(),
  author_clerk_id text not null,
  -- What it is. Kept separately from the columns below because a shared
  -- story can be taken down later (article_id becomes null) and the post
  -- must still say it was a story.
  kind            text not null check (kind in ('text', 'story', 'recording')),
  -- The words, or the comment on a shared story. Null when there are none.
  body            text check (body is null or char_length(body) between 1 and 500),
  -- Paths in the public `reader-post-photos` bucket, written by the site:
  -- "<author>/<uuid>_<width>x<height>.jpg".
  photos          text[] not null default '{}' check (cardinality(photos) <= 4),
  -- A shared story. Set null if the story is ever removed: the post stays,
  -- showing that the story is no longer available.
  article_id      uuid references public.articles(id) on delete set null,
  -- A published recording. One post per recording.
  recording_id    uuid unique references public.chautari_recordings(id) on delete cascade,
  created_at      timestamptz not null default now(),
  deleted_at      timestamptz,
  deleted_reason  text
                  check (deleted_reason is null or deleted_reason in ('author', 'unpublished', 'staff')),
  check ((deleted_at is null) = (deleted_reason is null)),
  -- text: words and/or photos. story: a card (its comment optional), no
  -- photos. recording: a published recording, nothing else.
  constraint reader_posts_kind_shape check (
    (kind = 'text' and (body is not null or cardinality(photos) > 0)
                   and article_id is null and recording_id is null)
    or (kind = 'story' and cardinality(photos) = 0 and recording_id is null)
    or (kind = 'recording' and cardinality(photos) = 0 and article_id is null and body is null)
  )
);

-- A profile's posts, and the feed (followed authors), newest first.
create index if not exists reader_posts_author_recent
  on public.reader_posts (author_clerk_id, created_at desc, id desc)
  where deleted_at is null;

alter table public.reader_posts enable row level security;

-- ----------------------------------------------------------------------------
--  Reading. Each returns live posts, newest first, after an optional cursor
--  (the last post's created_at and id), skipping suspended authors.
-- ----------------------------------------------------------------------------

-- The Following feed: posts by the people `p_viewer` follows (not their own).
create or replace function public.reader_feed_posts(
  p_viewer      text,
  p_before_at   timestamptz,
  p_before_id   uuid,
  p_limit       integer
)
returns setof public.reader_posts
language sql
stable
set search_path = public, pg_temp
as $$
  select p.*
    from public.reader_posts p
    join public.user_follows f
      on f.followee_clerk_id = p.author_clerk_id
     and f.follower_clerk_id = p_viewer
   where p.deleted_at is null
     and not public.is_reader_suspended(p.author_clerk_id)
     and (p_before_at is null or (p.created_at, p.id) < (p_before_at, p_before_id))
   order by p.created_at desc, p.id desc
   limit least(greatest(p_limit, 1), 50);
$$;

-- One person's posts, for their profile.
create or replace function public.reader_posts_by(
  p_author      text,
  p_before_at   timestamptz,
  p_before_id   uuid,
  p_limit       integer
)
returns setof public.reader_posts
language sql
stable
set search_path = public, pg_temp
as $$
  select p.*
    from public.reader_posts p
   where p.author_clerk_id = p_author
     and p.deleted_at is null
     and not public.is_reader_suspended(p.author_clerk_id)
     and (p_before_at is null or (p.created_at, p.id) < (p_before_at, p_before_id))
   order by p.created_at desc, p.id desc
   limit least(greatest(p_limit, 1), 50);
$$;

-- People to follow, for someone who follows nobody yet: the most followed
-- readers, then the newest, never themselves or anyone suspended.
create or replace function public.reader_follow_suggestions(
  p_viewer  text,
  p_limit   integer
)
returns table (
  clerk_user_id  text,
  username       text,
  display_name   text,
  bio            text,
  avatar_url     text,
  follower_count bigint
)
language sql
stable
set search_path = public, pg_temp
as $$
  select r.clerk_user_id, r.username, r.display_name, r.bio, r.avatar_url,
         (select count(*) from public.user_follows f where f.followee_clerk_id = r.clerk_user_id)
    from public.reader_profiles r
   where r.clerk_user_id <> coalesce(p_viewer, '')
     and not public.is_reader_suspended(r.clerk_user_id)
     and not exists (
       select 1 from public.user_follows f
        where f.follower_clerk_id = p_viewer and f.followee_clerk_id = r.clerk_user_id
     )
   order by 6 desc, r.created_at desc
   limit least(greatest(p_limit, 1), 30);
$$;

-- ----------------------------------------------------------------------------
--  Published recordings become posts. Whatever publishes or withdraws a
--  recording (the host's route today, staff later), its post follows:
--    published (and not deleted)  → the post exists, dated when published
--    withdrawn or deleted         → the post is removed ('unpublished')
--  A post the author deleted is the author's choice; the route that deletes
--  it also unpublishes the recording, so the two never disagree.
-- ----------------------------------------------------------------------------

create or replace function public.sync_recording_post()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  if new.published_at is not null and new.deleted_at is null then
    insert into public.reader_posts (author_clerk_id, kind, recording_id, created_at)
    values (new.host_clerk_id, 'recording', new.id, new.published_at)
    on conflict (recording_id) do update
      set deleted_at = null, deleted_reason = null, created_at = excluded.created_at
      where public.reader_posts.deleted_at is not null;
  else
    update public.reader_posts
       set deleted_at = now(), deleted_reason = 'unpublished'
     where recording_id = new.id and deleted_at is null;
  end if;
  return new;
end;
$$;

drop trigger if exists chautari_recordings_post on public.chautari_recordings;
-- Recordings are never created published, so updates are enough.
create trigger chautari_recordings_post
  after update of published_at, deleted_at on public.chautari_recordings
  for each row
  when (old.published_at is distinct from new.published_at or old.deleted_at is distinct from new.deleted_at)
  execute function public.sync_recording_post();

-- Server only. Functions are executable by PUBLIC by default and Supabase
-- adds anon/authenticated, so all three are revoked.
revoke all on function public.reader_feed_posts(text, timestamptz, uuid, integer) from public, anon, authenticated;
revoke all on function public.reader_posts_by(text, timestamptz, uuid, integer) from public, anon, authenticated;
revoke all on function public.reader_follow_suggestions(text, integer) from public, anon, authenticated;
revoke all on function public.sync_recording_post() from public, anon, authenticated;
grant execute on function public.reader_feed_posts(text, timestamptz, uuid, integer) to service_role;
grant execute on function public.reader_posts_by(text, timestamptz, uuid, integer) to service_role;
grant execute on function public.reader_follow_suggestions(text, integer) to service_role;

-- ----------------------------------------------------------------------------
--  Photos: a PUBLIC bucket, like room banners (served as
--  media.icn.news/reader-post-photos/...). Only the site writes, after
--  resizing; re-encoding drops EXIF (no GPS position published).
-- ----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, allowed_mime_types)
values ('reader-post-photos', 'reader-post-photos', true, array['image/jpeg'])
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
--  Reports on posts (reader_reports, 2026-11-reader-safety.sql): a new
--  context, a link to the post, and a copy of what it showed, so the
--  evidence survives the author deleting it. The words go in message_text,
--  as for chat, so the review page shows them unchanged.
-- ----------------------------------------------------------------------------

alter table public.reader_reports
  add column if not exists post_id uuid references public.reader_posts(id) on delete set null,
  add column if not exists post_snapshot jsonb;

alter table public.reader_reports drop constraint if exists reader_reports_context_check;
alter table public.reader_reports add constraint reader_reports_context_check
  check (context in ('chautari_person', 'chautari_message', 'chautari_room', 'profile', 'post'));
