-- ============================================================================
--  INNER CIRCLE NEPAL — Chautari recordings
-- ============================================================================
--  Copy of the site repo's supabase/2026-12-chautari-recordings.sql, so the
--  local stack (npx supabase db reset) has the table. Production applies the
--  site file by hand in the SQL editor.
--
--  Run once in the Supabase SQL editor, after 2026-10-chautari.sql.
--  Idempotent: safe to re-run.
--
--  One row per recording of a room. LiveKit Egress writes the audio file to
--  storage; this row is our record of it: who owns it, where the file is, how
--  far the recording got, and when the file goes. Written only by the server
--  (service role): the start/stop routes, the egress webhook, the reconcile
--  and expiry jobs. RLS is on with no policies, so the anon key reads nothing;
--  recordings are private and played back through signed URLs from the site.
--
--  Lifecycle (`status`):
--    starting   a slot is claimed (claim_recording_slot) and Egress was asked
--    active     Egress reported it running
--    stopping   someone pressed Stop, or the room ended; waiting for the file
--    complete   the file is written (file_path, duration_ms, size_bytes)
--    failed     Egress failed, or never started (`error` says why)
--  The file's removal is separate from that: `deleted_at` + `deleted_reason`
--  (the row stays, so the history of what was recorded survives).
--
--  Who sees it (decided 2026-12-04):
--    private    only the host (the default)
--    shared     anyone with the link (`share_token`), played in the app
--    published  also in the host's followers' feeds
--  An unshared, unpublished recording is deleted 10 days after it ends
--  (`expires_at`); the host is warned 2 days and 1 day before. Sharing or
--  publishing clears `expires_at`; withdrawing both sets it again.
--
--  Stage consent: while a room records, nobody goes on stage without agreeing
--  to be recorded (`chautari_participants.recording_consent_at`).
-- ============================================================================

create table if not exists public.chautari_recordings (
  id              uuid primary key default gen_random_uuid(),
  room_id         uuid not null references public.chautari_rooms(id) on delete cascade,
  -- The room's host when recording started: the recording's owner.
  host_clerk_id   text not null,
  -- Who pressed Record (the host, or a moderator if that is allowed).
  started_by      text not null,
  -- LiveKit's id (EG_…), known once Egress accepts the request.
  egress_id       text unique,
  status          text not null default 'starting'
                  check (status in ('starting', 'active', 'stopping', 'complete', 'failed')),
  -- Path inside the recordings bucket (never a full URL: storage can move).
  file_path       text,
  duration_ms     integer check (duration_ms is null or duration_ms >= 0),
  size_bytes      bigint check (size_bytes is null or size_bytes >= 0),
  error           text,
  created_at      timestamptz not null default now(),
  started_at      timestamptz,
  ended_at        timestamptz,
  -- The room's title when recording started (the room can be renamed).
  title           text,
  -- When the file is deleted unless shared or published. Set when it completes.
  expires_at      timestamptz,
  -- Deletion warnings sent to the host.
  warned_2d_at    timestamptz,
  warned_1d_at    timestamptz,
  -- Anyone with the link can play it. A new token on every share, so a link
  -- withdrawn and shared again doesn't revive the old one.
  share_token     text unique,
  shared_at       timestamptz,
  -- In followers' feeds.
  published_at    timestamptz,
  deleted_at      timestamptz,
  deleted_reason  text
                  check (deleted_reason is null or deleted_reason in ('expired', 'host', 'suspension', 'staff')),
  check ((deleted_at is null) = (deleted_reason is null)),
  check ((share_token is null) = (shared_at is null))
);

-- One recording at a time per room.
create unique index if not exists chautari_recordings_one_running_per_room
  on public.chautari_recordings (room_id)
  where status in ('starting', 'active', 'stopping');

-- "Your recordings": a host's, newest first.
create index if not exists chautari_recordings_host_recent
  on public.chautari_recordings (host_clerk_id, created_at desc);

-- The expiry job: files whose time is up.
create index if not exists chautari_recordings_expiring
  on public.chautari_recordings (expires_at)
  where deleted_at is null and expires_at is not null;

-- Published recordings, for the feed and profiles.
create index if not exists chautari_recordings_published
  on public.chautari_recordings (host_clerk_id, published_at desc)
  where published_at is not null and deleted_at is null;

alter table public.chautari_recordings enable row level security;

-- Agreed to be recorded in this room (asked before going on stage while it
-- records). Kept for the room's life: one answer covers a later recording.
alter table public.chautari_participants
  add column if not exists recording_consent_at timestamptz;

-- ----------------------------------------------------------------------------
--  claim_recording_slot: the concurrency cap, counted atomically.
--
--  The recorder runs on a server with room for only so many recordings at
--  once (13 on the current droplet, decided 2026-12-03). Counting in the route
--  and then inserting would let two hosts pressing Record together both get
--  the last slot, so the count and the insert happen here, under a lock that
--  serialises every claim. The route calls this before asking Egress, and
--  marks the row `failed` if Egress then refuses.
--
--  A `starting` row with no egress id after 5 minutes is a start that died
--  half way (the route crashed before Egress answered); it no longer holds a
--  slot. The reconcile job marks such rows failed.
--
--  Returns jsonb:
--    { status: 'claimed', id, running }   running includes this one
--    { status: 'busy', running }          the cap is reached: refuse, alert
--    { status: 'already_recording', id }  this room is already recording
-- ----------------------------------------------------------------------------

drop function if exists public.claim_recording_slot(uuid, text, text, integer);

create or replace function public.claim_recording_slot(
  p_room_id     uuid,
  p_host        text,
  p_started_by  text,
  p_title       text,
  p_limit       integer
)
returns jsonb
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_running  integer;
  v_existing uuid;
  v_id       uuid;
begin
  perform pg_advisory_xact_lock(hashtext('chautari_recordings.slots'));

  select id into v_existing
    from public.chautari_recordings
   where room_id = p_room_id
     and status in ('starting', 'active', 'stopping')
     and not (status = 'starting' and egress_id is null and created_at < now() - interval '5 minutes');
  if v_existing is not null then
    return jsonb_build_object('status', 'already_recording', 'id', v_existing);
  end if;

  select count(*) into v_running
    from public.chautari_recordings
   where status in ('starting', 'active', 'stopping')
     and not (status = 'starting' and egress_id is null and created_at < now() - interval '5 minutes');
  if v_running >= p_limit then
    return jsonb_build_object('status', 'busy', 'running', v_running);
  end if;

  -- A dead start in this room still sits in the one-per-room index: retire it.
  update public.chautari_recordings
     set status = 'failed', ended_at = now(), error = coalesce(error, 'start abandoned')
   where room_id = p_room_id
     and status = 'starting' and egress_id is null and created_at < now() - interval '5 minutes';

  insert into public.chautari_recordings (room_id, host_clerk_id, started_by, title)
  values (p_room_id, p_host, p_started_by, p_title)
  returning id into v_id;

  return jsonb_build_object('status', 'claimed', 'id', v_id, 'running', v_running + 1);
end;
$$;

-- Server only. Functions are executable by PUBLIC by default and Supabase
-- adds anon/authenticated, so all three are revoked.
revoke all on function public.claim_recording_slot(uuid, text, text, text, integer) from public, anon, authenticated;
grant execute on function public.claim_recording_slot(uuid, text, text, text, integer) to service_role;

-- ----------------------------------------------------------------------------
--  The files: a PRIVATE bucket. Egress uploads through Storage's S3 endpoint
--  (keys in Egress's own config); the site plays them back through signed
--  URLs. Nothing here is public, unlike chautari-banners.
-- ----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, allowed_mime_types)
values ('chautari-recordings', 'chautari-recordings', false, array['audio/ogg', 'application/ogg'])
on conflict (id) do update set public = false;
