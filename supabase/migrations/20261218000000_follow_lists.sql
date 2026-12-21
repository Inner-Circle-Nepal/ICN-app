-- Copy of supabase/legacy-migrations/20261218_follow_lists.sql, so the local
-- stack has it. Production applies that file by hand.
-- ============================================================================
--  Followers and following: counts for everyone, lists for their owner.
--
--  Decided 2026-12-18: anyone may see how many followers a reader has and
--  how many people they follow; only the reader may see who those people
--  are. The site answers both (`GET /api/reader/profile/[username]/
--  follow-status`, `/followers`, `/following`) through the functions below,
--  with the service role. Suspended readers are left out of both counts and
--  both lists.
--
--  So that the lists are private in fact and not only in the site's routes,
--  the public read policy on `user_follows` goes: with it, anyone holding
--  the app's public key could read every follow. Nothing reads the table
--  with that key (checked 2026-12-18: the app never has; the site, the push
--  senders and the SQL functions all use the service role).
--
--  Run once in the Supabase SQL editor, after the site's
--  2026-11-reader-safety.sql (for is_reader_suspended). Safe to re-run.
--  Apply before deploying a site that calls these functions.
-- ============================================================================

-- ----------------------------------------------------------------------------
--  Private table: no public reads, no client writes (the site writes with
--  the service role, which RLS doesn't apply to).
-- ----------------------------------------------------------------------------

drop policy if exists user_follows_public_read on public.user_follows;
revoke all on table public.user_follows from anon, authenticated;

-- ----------------------------------------------------------------------------
--  Newest-first paging of both lists. The primary key (follower, followee)
--  finds someone's following but not in date order; the old followee index
--  finds their followers, also not in date order. These replace it.
-- ----------------------------------------------------------------------------

create index if not exists user_follows_followee_recent_idx
  on public.user_follows (followee_clerk_id, created_at desc);
create index if not exists user_follows_follower_recent_idx
  on public.user_follows (follower_clerk_id, created_at desc);
drop index if exists public.user_follows_followee_idx;

-- ----------------------------------------------------------------------------
--  The two counts, without suspended readers.
-- ----------------------------------------------------------------------------

create or replace function public.reader_follow_counts(p_reader text)
returns table (followers bigint, following bigint)
language sql
stable
set search_path = public, pg_temp
as $$
  select
    (select count(*) from public.user_follows f
      where f.followee_clerk_id = p_reader
        and not public.is_reader_suspended(f.follower_clerk_id)),
    (select count(*) from public.user_follows f
      where f.follower_clerk_id = p_reader
        and not public.is_reader_suspended(f.followee_clerk_id));
$$;

-- ----------------------------------------------------------------------------
--  One page of a reader's list, newest follow first. p_list is 'followers'
--  (people who follow p_reader) or 'following' (people p_reader follows).
--  The cursor is the last row's followed_at and username (unique, and not
--  private like the Clerk id). `you_follow` says whether p_reader follows
--  that person: always true in 'following', a follow-back in 'followers'.
-- ----------------------------------------------------------------------------

create or replace function public.reader_follow_list(
  p_reader          text,
  p_list            text,
  p_before_at       timestamptz,
  p_before_username text,
  p_limit           integer
)
returns table (
  username     text,
  display_name text,
  avatar_url   text,
  followed_at  timestamptz,
  you_follow   boolean
)
language sql
stable
set search_path = public, pg_temp
as $$
  -- Two branches so each uses its own index; the p_list test is a constant,
  -- so Postgres skips the branch that doesn't apply.
  (select r.username, r.display_name, r.avatar_url, f.created_at,
          exists (
            select 1 from public.user_follows back
             where back.follower_clerk_id = p_reader
               and back.followee_clerk_id = r.clerk_user_id
          )
     from public.user_follows f
     join public.reader_profiles r on r.clerk_user_id = f.follower_clerk_id
    where p_list = 'followers'
      and f.followee_clerk_id = p_reader
      and not public.is_reader_suspended(r.clerk_user_id)
      and (p_before_at is null or (f.created_at, r.username) < (p_before_at, p_before_username))
    order by f.created_at desc, r.username desc
    limit least(greatest(p_limit, 1), 50))
  union all
  (select r.username, r.display_name, r.avatar_url, f.created_at, true
     from public.user_follows f
     join public.reader_profiles r on r.clerk_user_id = f.followee_clerk_id
    where p_list = 'following'
      and f.follower_clerk_id = p_reader
      and not public.is_reader_suspended(r.clerk_user_id)
      and (p_before_at is null or (f.created_at, r.username) < (p_before_at, p_before_username))
    order by f.created_at desc, r.username desc
    limit least(greatest(p_limit, 1), 50))
  order by 4 desc, 1 desc;
$$;

-- Supabase grants execute on new functions to anon and authenticated by
-- default; these are for the site's service role only.
revoke all on function public.reader_follow_counts(text) from public, anon, authenticated;
revoke all on function public.reader_follow_list(text, text, timestamptz, text, integer) from public, anon, authenticated;
grant execute on function public.reader_follow_counts(text) to service_role;
grant execute on function public.reader_follow_list(text, text, timestamptz, text, integer) to service_role;
