-- ============================================================================
-- Passport Community — 02: Verified-only leaderboard + phone cleanup
-- ============================================================================
-- WHAT THIS DOES
--   1. Hides unverified accounts from the public leaderboard
--      (public_leaderboard), so a signup that stops at email
--      verification never appears in Live Cohort Standings. This fixes
--      the Dec 6 QA finding: an unverified test account ("TestCompany123")
--      showed as #4 with 50 pts before ever verifying its email.
--      public_leaderboard_enriched selects FROM public_leaderboard, so
--      it follows automatically — it is NOT recreated here.
--   2. Gates the +50 welcome points on verification — with no separate
--      points change: the +50 IS the view's base 50 (see the view
--      definition below). Excluding the row until the email is
--      confirmed IS the gating: an unverified account gets no row and
--      therefore no 50 pts anywhere the site can see.
--   3. Clears the program's SMS number (504) 408-6299 where it was
--      stored as a member's own phone number (item 12), including the
--      carrier stored alongside it.
--
-- RUN ORDER: 00 is reference only — never run. Run 01, then 02.
--   Run this whole file in the Supabase Dashboard SQL Editor, in one
--   go, against project fswpydvpmymyfwehzjqp. If any statement errors,
--   fix it and re-run the whole file (every statement is CREATE OR
--   REPLACE / read-only SELECT except the Step 3 UPDATE, which is
--   idempotent — re-running it changes nothing the second time).
--
-- MECHANISM CHOICE (why a SECURITY DEFINER function, not a plain join)
--   auth.users is not visible to the anon / authenticated roles, so a
--   plain JOIN to auth.users inside the view does not work for the
--   site's public reads. Two correct options were considered:
--     (a) a SECURITY DEFINER helper function the view calls — always
--         current, one small object, no schema change;
--     (b) a flag column on profiles maintained by a trigger on
--         auth.users — more moving parts (new column, trigger on the
--         auth schema, backfill) and the flag can drift out of sync.
--   Option (a) is implemented here. It follows the existing precedent
--   in this same database: check_email_exists() is already a
--   SECURITY DEFINER function reading auth.users (search_path
--   'public', 'auth'). The helper keeps the default EXECUTE TO PUBLIC
--   on purpose: the public leaderboard view must be able to call it
--   for anonymous readers. All it reveals is whether an unguessable
--   UUID has a confirmed email — not the email itself.
--   The profile auto-create triggers (handle_new_user /
--   handle_new_auth_user) are NOT touched: their definitions were not
--   retrieved (only their names/purpose are known), nothing about them
--   is guessed here, and this approach does not depend on them.
--
-- WHAT IT ASSUMES (all verified Dec 6, 2026 — see
--   /home/hatch/workspace/passport-test/schema-definitions.md)
--     * public.profiles (id uuid PK/FK auth.users(id), email,
--       public_alias UNIQUE, phone_number text NULL, carrier text
--       NULL, assigned_tracks text[]).
--     * public.public_leaderboard view with the definition in
--       00-backup (score = 50 base + attendance + homework + bonus).
--     * auth.users.email_confirmed_at is the confirmation timestamp
--       (NULL = not confirmed).
--
-- ROLLBACK
--   The original public_leaderboard definition is in
--   00-backup-originals-2026-12-06.sql (commented reference). To roll
--   back, copy it out of that file and run it in the SQL Editor; the
--   helper function can be left in place (harmless) or dropped with
--   DROP FUNCTION public.is_user_email_confirmed(uuid); — drop the
--   view change FIRST, or the view will fail (it calls the helper).
--   To undo the phone cleanup you would need the old values — they
--   are NOT recoverable from this file, so confirm the Step 3.1
--   preview before running Step 3.2.
-- ============================================================================

-- --------------------------------------------------------------------------
-- Step 0 — Pre-flight checks (read-only). Run as the SQL Editor
-- (postgres role), which CAN see auth.users — the site's anon /
-- authenticated roles cannot, which is exactly why Step 1 exists.
-- --------------------------------------------------------------------------
-- 0.1 The leaderboard view exists (expect 1).
SELECT count(*) AS leaderboard_view_exists
FROM information_schema.views
WHERE table_schema = 'public' AND table_name = 'public_leaderboard';
-- 0.2 Profiles whose email is NOT confirmed (these are the rows the
--     filter in Step 2 will hide). Review them: they should all be
--     test accounts or signups that never verified.
SELECT p.id, p.email, p.public_alias
FROM public.profiles p
JOIN auth.users u ON u.id = p.id
WHERE u.email_confirmed_at IS NULL;
-- 0.3 The SECURITY DEFINER precedent exists (expect 1 row).
SELECT proname FROM pg_proc WHERE proname = 'check_email_exists';

-- --------------------------------------------------------------------------
-- Step 1 — Helper: is this user's email confirmed?
--   SECURITY DEFINER + search_path 'public','auth', mirroring the
--   existing check_email_exists() in this database. Returns false for
--   unknown/NULL ids. Called by the view once per profile row.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_user_email_confirmed(p_user_id uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public', 'auth'
AS $function$
  SELECT EXISTS (
    SELECT 1 FROM auth.users u
    WHERE u.id = p_user_id AND u.email_confirmed_at IS NOT NULL
  );
$function$;

COMMENT ON FUNCTION public.is_user_email_confirmed(uuid) IS 'True when the auth.users row for this id has a non-null email_confirmed_at (change-list item 2, Dec 6, 2026). SECURITY DEFINER so the public leaderboard view can filter on confirmation status — anon/authenticated roles cannot read auth.users directly. Mirrors the existing check_email_exists() precedent.';

-- --------------------------------------------------------------------------
-- Step 2 — Recreate public_leaderboard with the verified-only filter.
--   Original definition copied verbatim from 00-backup, with ONE change:
--   expanded_tracks now filters to confirmed emails:
--     WHERE public.is_user_email_confirmed(p.id)
--   Output columns are unchanged (alias, track_label, score,
--   streak_count, rank, is_final_locked, is_checked_in_live), so
--   public_leaderboard_enriched — which selects FROM public_leaderboard
--   — follows automatically and is NOT recreated.
--   The +50 welcome points are the view's base 50: hiding the row
--   until confirmation IS the gating; no points change is needed.
-- --------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.public_leaderboard AS
WITH expanded_tracks AS (
  SELECT p.id AS internal_id, p.public_alias,
    CASE WHEN t.track_label = 'ALL'::text THEN 'Masterclass 5'::text ELSE t.track_label END AS track_label
  FROM profiles p
  CROSS JOIN LATERAL unnest(p.assigned_tracks) t(track_label)
  WHERE public.is_user_email_confirmed(p.id)
),
track_points AS (
  SELECT DISTINCT et.internal_id, et.public_alias, et.track_label,
    50 + COALESCE((SELECT sum(a.points_awarded) AS sum FROM attendance_logs a WHERE a.user_id = et.internal_id AND a.track_label = et.track_label), 0::bigint)
       + COALESCE((SELECT sum(h.points_awarded) AS sum FROM homework_submissions h WHERE h.user_id = et.internal_id AND h.track_label = et.track_label), 0::bigint)
       + COALESCE((SELECT sum(b.points_awarded) AS sum FROM bonus_points_logs b WHERE b.user_id = et.internal_id AND b.track_label = et.track_label), 0::bigint) AS score,
    COALESCE((SELECT count(*) AS count FROM attendance_logs a WHERE a.user_id = et.internal_id AND a.track_label = et.track_label), 0::bigint)::integer AS streak_count,
    (EXISTS (SELECT 1 FROM live_checkins lc JOIN sessions s ON s.id = lc.session_id WHERE lc.user_id = et.internal_id AND s.track_label = et.track_label AND now() >= (s.starts_at - '00:15:00'::interval) AND now() <= (s.ends_at + '00:15:00'::interval))) AS is_checked_in_live
  FROM expanded_tracks et
)
SELECT public_alias AS alias, track_label, score::integer AS score, streak_count,
  rank() OVER (PARTITION BY track_label ORDER BY track_points.score DESC, streak_count DESC, internal_id)::integer AS rank,
  is_track_locked(track_label) AS is_final_locked,
  is_checked_in_live
FROM track_points;

-- --------------------------------------------------------------------------
-- Step 3 — Phone cleanup (item 12). The program's SMS number
--   (504) 408-6299 was stored as members' own phone numbers (it is also
--   the owner's personal cell — it must never be a member's phone).
--   Matching is digit-normalized and takes the LAST 10 digits, so
--   '(504) 408-6299', '504-408-6299', '5044086299' and '+1 504-408-6299'
--   all match. The carrier is cleared on the same rows because it was
--   stored alongside the wrong number.
--
--   STOP — READ 3.1 BEFORE RUNNING 3.2. The UPDATE is idempotent and
--   only touches rows matching the same predicate as the preview, but
--   the old phone values are NOT recoverable afterwards. To run only
--   the preview, highlight and run 3.1 on its own first.
-- --------------------------------------------------------------------------
-- 3.1 PREVIEW — rows the cleanup would affect. Expect: only test
--     accounts / rows that wrongly hold the program number.
SELECT id, email, public_alias, phone_number, carrier
FROM public.profiles
WHERE right(regexp_replace(COALESCE(phone_number, ''), '\D', '', 'g'), 10) = '5044086299';
-- 3.2 Apply the cleanup (only after reviewing 3.1).
UPDATE public.profiles
SET phone_number = NULL, carrier = NULL
WHERE right(regexp_replace(COALESCE(phone_number, ''), '\D', '', 'g'), 10) = '5044086299';

-- --------------------------------------------------------------------------
-- Step 4 — Verification (read-only). Run these after Steps 1–3.
-- --------------------------------------------------------------------------
-- 4.1 No unverified profile is visible in the leaderboard (expect 0).
--     (Checks every leaderboard row's alias back to its profile.)
SELECT count(*) AS unverified_rows_in_leaderboard
FROM public.public_leaderboard lb
WHERE NOT public.is_user_email_confirmed(
  (SELECT p.id FROM public.profiles p WHERE p.public_alias = lb.alias LIMIT 1)
);
-- 4.2 Leaderboard still has its verified rows (expect the real cohort).
SELECT count(*) AS leaderboard_rows FROM public.public_leaderboard;
SELECT alias, track_label, score, rank
FROM public.public_leaderboard
ORDER BY track_label, rank
LIMIT 10;
-- 4.3 The enriched view follows the base view automatically:
--     its row count must equal the leaderboard's (expect equal).
SELECT (SELECT count(*) FROM public.public_leaderboard) AS leaderboard_rows,
       (SELECT count(*) FROM public.public_leaderboard_enriched) AS enriched_rows;
-- 4.4 The view calls the helper (expect 't').
SELECT pg_get_viewdef('public.public_leaderboard', true) ILIKE '%is_user_email_confirmed%' AS view_calls_helper;
-- 4.5 Phone cleanup took effect (expect 0 rows still holding it).
SELECT count(*) AS rows_still_holding_program_number
FROM public.profiles
WHERE right(regexp_replace(COALESCE(phone_number, ''), '\D', '', 'g'), 10) = '5044086299';
-- ============================================================================
