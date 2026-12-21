-- ============================================================================
-- Passport Community — 03: SuccessWork rename + new window + streak removal
-- ============================================================================
-- WHAT THIS DOES (owner decisions, Dec 6, 2026 — all approved)
--   1. FULL RENAME: "homework" becomes "SuccessWork" everywhere, including
--      the database. SuccessWork IS homework — one unified thing.
--        * homework_submissions  → successwork_submissions (table rename;
--          the old successwork_submissions table was a separate, EMPTY,
--          unused parallel system — it is dropped first, see Step 1)
--        * submit_homework_entry → submit_successwork_entry (5-arg; the
--          unreachable 4-arg overload is dropped)
--        * get_my_session_homework → get_my_session_successwork
--        * admin_update_session: p_homework_prompt → p_successwork_prompt,
--          and it now writes sessions.successwork_prompt
--        * admin_list_homework_submissions → admin_list_successwork_submissions
--        * sessions.homework_prompt → successwork_prompt (backfilled from
--          homework_prompt, then the old column is dropped)
--        * sessions.homework_due_at is dropped (provably unused: no app
--          code and no function references it)
--        * storage bucket cohort-homework → cohort-successwork (new bucket
--          + renamed policies; the 4 files move separately — see Step 13)
--   2. NEW WINDOW RULE (replaces file 01's rule): a session's survey and
--      SuccessWork open at that session's starts_at and expire one week
--      after the last session of the masterclass — but never past the
--      start of the next masterclass:
--        closes_at = MIN(last session starts_at + 7 days,
--                        first starts_at of the NEXT masterclass)
--      "Next masterclass" = the earliest session start after this track's
--      last start, in any track (tracks are sequential cohorts). Both the
--      survey and SuccessWork share this window. is_track_locked now locks
--      exactly when the last window closes (it reuses
--      session_submission_window, so the two can never drift apart).
--   3. STREAK REMOVED ENTIRELY: no "streak" anywhere.
--        * Survey points are a flat 100 (the +25 for a second survey is
--          gone, with the prior-count logic that computed it).
--        * streak_count is removed from public_leaderboard,
--          public_leaderboard_enriched, and the get_member_dashboard
--          standings. The rank tiebreak is now ORDER BY score DESC,
--          internal_id.
--   4. PAST POINTS RECALCULATED to the new rules (attendance → 100;
--      SuccessWork → 100 + 50 if on-time). Today these UPDATEs affect
--      0 rows (attendance_logs, homework_submissions and
--      successwork_submissions are all empty, verified Dec 6, 10:26 CST)
--      — they are included so the migration is correct for any rows
--      created before it runs. Test bonus rows are ALSO cleared (Step
--      14b, owner decision Dec 6, 2026): the 149/63/50 leaderboard
--      scores were manual test numbers, and the accounts are deleted
--      soon — after the clear every leaderboard score is the 50 base
--      until real work is completed.
--
-- RUN ORDER: 00 is reference only — never run. 01 and 02 have ALREADY RUN
--   on live (Dec 6, 2026, all verifications passed). Run 03 AFTER 01+02.
--   Run this whole file in the Supabase Dashboard SQL Editor, in one go,
--   against project fswpydvpmymyfwehzjqp.
--
-- TRANSACTION: the migration (Steps 1–14) runs inside BEGIN/COMMIT, so a
--   failed statement rolls the whole migration back and the database is
--   left exactly as it was. The Step 0 pre-flight checks run first, outside
--   the transaction (read-only). The Step 15 verification SELECTs run inside
--   the transaction, just before COMMIT, so they show the post-migration
--   state.
--
-- WHAT IT ASSUMES (all verified Dec 6, 2026)
--     * Files 01 and 02 have run: session_submission_window(),
--       submit_attendance_checkin, both submit_homework_entry overloads,
--       get_member_dashboard, is_track_locked (file-01 version),
--       is_user_email_confirmed(), and the verified-only
--       public_leaderboard (file 02) all exist with the definitions in
--       01/02 and 00-backup.
--     * public.sessions (id text PK, track_label, session_number,
--       starts_at/ends_at timestamptz, homework_prompt text NOT NULL,
--       successwork_prompt text NULL, homework_due_at timestamptz NULL,
--       successwork_pdf_url text NULL), 114 rows, tracks Masterclass 1–12.
--       successwork_prompt is NULL on all 114 rows; homework_prompt is
--       NOT NULL on all 114 — the backfill copies all 114.
--     * homework_submissions (id uuid PK, user_id, session_id, track_label,
--       notes_text, storage_object_path, is_on_time, points_awarded,
--       disclaimer_accepted, created_at) — 0 rows.
--     * successwork_submissions (the OLD parallel table: id uuid PK,
--       session_id, user_id, response_text, metrics_json, attachment_path,
--       attachment_name, status, points_awarded, submitted_at) — 0 rows,
--       referenced ONLY by submit_session_successwork (verified Dec 6).
--     * attendance_logs — 0 rows. bonus_points_logs: FFCDC_Admin 99,
--       TestUser1 13, TestUser2 0, TestCompany123 0 (these reconcile with
--       the leaderboard: +50 base = 149 / 63 / 50 / 50).
--     * Storage: bucket cohort-homework holds 4 files; bucket
--       successwork-files holds 0 files; bucket member-branding
--       untouched. Storage policies (see Step 13 for the verbatim
--       definitions): 'Allow cohort-homework read' (SELECT),
--       'Users upload own homework files' (INSERT),
--       'Allow successwork file access' (ALL, on successwork-files).
--     * The app (PR #1, same change set) calls submit_successwork_entry,
--       get_my_session_successwork, admin_list_successwork_submissions,
--       admin_update_session with p_successwork_prompt, reads
--       successwork_done / successwork_prompt / window_opens_at /
--       window_closes_at from get_member_dashboard, and uploads to the
--       cohort-successwork bucket. Deploy the app and run this file
--       together — the app and the database must change at the same time.
--
-- ROLLBACK (read this before running)
--   * Table rename reverses with:
--       ALTER TABLE public.successwork_submissions RENAME TO homework_submissions;
--     (the renamed table keeps the same columns and rows).
--   * The dropped 4-arg submit_homework_entry overload, the dropped
--     submit_session_successwork function, and the dropped
--     successwork_submissions table would need re-creation from
--     00-backup-originals-2026-12-06.sql and the definitions in
--     ~/workspace/passport-test/schema-definitions.md. The dropped table
--     was EMPTY, so no submission data is lost by dropping it.
--   * The dropped columns homework_prompt and homework_due_at: the prompt
--     text is preserved — it was backfilled into successwork_prompt
--     (Step 12) before the column was dropped, so it can be restored
--     from there. homework_due_at held no data the app or any function
--     used (it was NULL or stale; verify with the Step 0 check).
--   * The old function bodies (submit_homework_entry both overloads,
--     submit_attendance_checkin with +25, get_member_dashboard with
--     streak_count, the old session_submission_window, the old
--     is_track_locked, the old leaderboard views) are all recoverable
--     from 00-backup (originals) and files 01/02 (post-01/02 state).
--   * The new bucket + policies can be dropped after the files are moved
--     back (see Step 13). The old bucket cohort-homework and its policies
--     are NOT dropped by this file — they stay until the files move.
-- ============================================================================

-- --------------------------------------------------------------------------
-- Step 0 — Pre-flight checks (read-only). Confirm the expected state
-- before changing anything. Expected results are noted inline.
-- --------------------------------------------------------------------------
-- 0.1 Sessions and prompts (expect: 114 rows; 114 NULL successwork_prompt;
--     114 NOT NULL homework_prompt).
SELECT count(*) AS sessions_rows,
  count(*) FILTER (WHERE successwork_prompt IS NULL) AS sw_prompt_null,
  count(*) FILTER (WHERE homework_prompt IS NOT NULL) AS hw_prompt_present,
  count(*) FILTER (WHERE homework_due_at IS NOT NULL) AS hw_due_at_present
FROM public.sessions;
-- 0.2 Submission / attendance tables are empty (expect 0, 0, 0 — the
--     recalculation UPDATEs in Step 14 will affect 0 rows).
SELECT (SELECT count(*) FROM public.homework_submissions) AS homework_rows,
       (SELECT count(*) FROM public.successwork_submissions) AS old_successwork_rows,
       (SELECT count(*) FROM public.attendance_logs) AS attendance_rows;
-- 0.3 Bonus totals per account (expect FFCDC_Admin 99, TestUser1 13,
--     TestUser2 0, TestCompany123 0; leaderboard scores are these + 50
--     base = 149 / 63 / 50 / 50). Bonus rows ARE deleted in Step 14b
--     (owner decision Dec 6, 2026) — this pre-flight SELECT shows the
--     before-state.
SELECT p.public_alias, COALESCE(sum(b.points_awarded), 0) AS bonus_total
FROM public.profiles p
LEFT JOIN public.bonus_points_logs b ON b.user_id = p.id
GROUP BY p.public_alias
ORDER BY bonus_total DESC;
-- 0.4 The functions this migration renames / replaces exist (expect the
--     6 homework-mentioning functions plus the helpers).
SELECT proname, pg_get_function_identity_arguments(oid) AS args
FROM pg_proc
WHERE proname IN ('submit_homework_entry', 'submit_session_successwork', 'get_my_session_homework',
                  'admin_update_session', 'admin_list_homework_submissions', 'session_submission_window',
                  'submit_attendance_checkin', 'get_member_dashboard', 'is_track_locked', 'is_user_email_confirmed')
  AND prokind <> 'a'
ORDER BY proname, args;
-- 0.5 Buckets and files (expect cohort-homework 4 files, successwork-files 0 files).
SELECT bucket_id, count(*) AS objects FROM storage.objects WHERE bucket_id IN ('cohort-homework', 'successwork-files') GROUP BY bucket_id;
SELECT id, name, public FROM storage.buckets WHERE id IN ('cohort-homework', 'successwork-files', 'member-branding');

BEGIN;

-- --------------------------------------------------------------------------
-- Step 1 — Drop the unused parallel system (submit_session_successwork +
--   the OLD successwork_submissions table).
--   The app NEVER calls submit_session_successwork (verified by grep in
--   app.js, Dec 6, 2026), and only that function references the old
--   table, so dropping both breaks nothing else. The guard RAISEs if the
--   old table ever has rows — it is empty today (Step 0.2).
-- --------------------------------------------------------------------------
DO $$
BEGIN
  IF (SELECT count(*) FROM public.successwork_submissions) > 0 THEN
    RAISE EXCEPTION 'old successwork_submissions has % rows — aborting; merge the data first', (SELECT count(*) FROM public.successwork_submissions);
  END IF;
END $$;

DROP FUNCTION IF EXISTS public.submit_session_successwork(uuid, text, text, text, text);
DROP TABLE IF EXISTS public.successwork_submissions;

-- --------------------------------------------------------------------------
-- Step 2 — Rename the submissions table (homework_submissions is now the
--   ONE SuccessWork table). Columns are unchanged — they carry no
--   "homework" in their names (user_id, session_id, track_label,
--   notes_text, storage_object_path, is_on_time, points_awarded,
--   disclaimer_accepted, created_at).
--   The primary-key constraint keeps its auto-generated name unless
--   renamed — rename it too (guarded: only if it exists under that name).
-- --------------------------------------------------------------------------
ALTER TABLE public.homework_submissions RENAME TO successwork_submissions;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'homework_submissions_pkey') THEN
    ALTER TABLE public.successwork_submissions RENAME CONSTRAINT homework_submissions_pkey TO successwork_submissions_pkey;
  END IF;
END $$;

-- --------------------------------------------------------------------------
-- Step 3 — Rewrite session_submission_window() to the NEW close rule.
--   closes_at = MIN(last session starts_at + 7 days,
--                   first starts_at of the NEXT masterclass).
--   "Next masterclass" = the earliest session start after this track's
--   last start, in any track (tracks are sequential cohorts). NULL when
--   there is no later masterclass yet — then the close is last start + 7d.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.session_submission_window(p_session_id text)
RETURNS TABLE (opens_at timestamptz, closes_at timestamptz, is_last_session boolean)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  WITH target AS (
    SELECT s.starts_at AS start_at, s.track_label AS track
    FROM public.sessions s
    WHERE s.id = p_session_id
  ),
  last_start AS (
    SELECT MAX(s.starts_at) AS last_start_at
    FROM public.sessions s, target t
    WHERE s.track_label = t.track
  ),
  next_start AS (
    SELECT MIN(s.starts_at) AS next_start_at
    FROM public.sessions s, last_start l
    WHERE s.starts_at > l.last_start_at
  )
  SELECT
    t.start_at,
    LEAST(
      l.last_start_at + INTERVAL '7 days',
      COALESCE(n.next_start_at, l.last_start_at + INTERVAL '7 days')
    ),
    (t.start_at = l.last_start_at)
  FROM target t, last_start l, next_start n;
$function$;

COMMENT ON FUNCTION public.session_submission_window(text) IS 'Survey + SuccessWork availability window for one session (change-list item 1, revised Dec 6, 2026): opens at the session starts_at, closes one week after the last session starts_at of the same track_label — but never past the first starts_at of the next masterclass. Mirrors getSessionWindow() in session-window.js (local fallback is the uncapped close) — keep the two in sync.';

-- --------------------------------------------------------------------------
-- Step 4 — is_track_locked: lock exactly when the last window closes.
--   It reuses session_submission_window() for the track's last session,
--   so the lock and the window close can never drift apart. (Replaces
--   the file-01 version, which locked at last starts_at + 7 days without
--   the next-masterclass cap.)
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_track_locked(p_track_label text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    now() >= (
      SELECT w.closes_at
      FROM public.sessions s
      CROSS JOIN LATERAL public.session_submission_window(s.id) w
      WHERE s.track_label = p_track_label
      ORDER BY s.starts_at DESC
      LIMIT 1
    ),
    false
  );
$function$;

-- --------------------------------------------------------------------------
-- Step 5 — submit_attendance_checkin (the Session Survey): flat 100.
--   File 01's body, with the +25 and the prior-count logic that computed
--   it removed. Everything else is unchanged (auth, window guard via
--   session_submission_window — the new close applies automatically,
--   is_track_locked backstop, feedback >= 34 chars).
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_attendance_checkin(p_session_id text, p_nps_score smallint, p_feedback_text text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_session public.sessions%ROWTYPE;
  v_points INT;
  v_opens_at TIMESTAMPTZ;
  v_closes_at TIMESTAMPTZ;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  SELECT * INTO v_session FROM public.sessions WHERE id = p_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session not found';
  END IF;
  -- Availability window (item 1, revised). The survey now opens at
  -- starts_at and closes one week after the last session of the
  -- masterclass (capped at the next masterclass start). Admins bypass,
  -- matching the existing exemptions (see file header).
  IF v_profile.role <> 'admin' THEN
    SELECT w.opens_at, w.closes_at INTO v_opens_at, v_closes_at
      FROM public.session_submission_window(p_session_id) w;
    IF v_opens_at IS NULL THEN
      RAISE EXCEPTION 'Session not found';
    END IF;
    IF now() < v_opens_at THEN
      RAISE EXCEPTION 'Session survey opens %', v_opens_at;
    END IF;
    IF now() >= v_closes_at THEN
      RAISE EXCEPTION 'Session survey closed on %', v_closes_at;
    END IF;
  END IF;
  IF v_profile.role <> 'admin' AND public.is_track_locked(v_session.track_label) THEN
    RAISE EXCEPTION 'This Masterclass has concluded and points are locked';
  END IF;
  IF char_length(trim(COALESCE(p_feedback_text, ''))) < 34 THEN
    RAISE EXCEPTION 'Feedback must be at least 34 characters';
  END IF;
  -- Flat 100 points: the +25 second-survey bonus is removed (Dec 6,
  -- 2026). Step 14 recalculates past rows.
  v_points := 100;
  INSERT INTO public.attendance_logs (user_id, session_id, track_label, nps_score, feedback_text, points_awarded)
  VALUES (v_uid, p_session_id, v_session.track_label, p_nps_score, trim(p_feedback_text), v_points);
  RETURN jsonb_build_object('ok', true, 'points_awarded', v_points);
END;
$function$;

-- --------------------------------------------------------------------------
-- Step 6 — submit_successwork_entry (renamed 5-arg overload — the one
--   the app calls; app.js passes p_timezone).
--   File 01's 5-arg submit_homework_entry body, with:
--     * the function renamed (the old name is dropped below);
--     * INSERTs into the renamed successwork_submissions table;
--     * error messages say SuccessWork;
--     * the window guard (new close, via session_submission_window),
--       the survey-first gate, and the on-time logic (9:00 PM local the
--       day before the next session starts, else session start + 6 days
--       at 9 PM) are unchanged.
--   Then DROP both submit_homework_entry overloads. The 4-arg overload
--   was unreachable anyway (a 4-arg call resolves to the 5-arg overload
--   with p_timezone DEFAULT NULL, so it errored "function is not unique").
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_successwork_entry(p_session_id text, p_notes_text text, p_storage_path text, p_disclaimer_accepted boolean, p_timezone text DEFAULT NULL::text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_session public.sessions%ROWTYPE;
  v_survey_done BOOLEAN;
  v_tz TEXT;
  v_next_start TIMESTAMPTZ;
  v_due_local TIMESTAMPTZ;
  v_on_time BOOLEAN;
  v_points INT;
  v_opens_at TIMESTAMPTZ;
  v_closes_at TIMESTAMPTZ;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  IF NOT COALESCE(p_disclaimer_accepted, false) THEN
    RAISE EXCEPTION 'You must accept the submission terms';
  END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  SELECT * INTO v_session FROM public.sessions WHERE id = p_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session not found';
  END IF;
  -- Availability window (item 1, revised). Admins bypass (see file header).
  -- Checked before the survey gate, matching the client's pre-check
  -- order: a closed/not-yet-open window reports the window error even
  -- when the survey is also incomplete.
  IF v_profile.role <> 'admin' THEN
    SELECT w.opens_at, w.closes_at INTO v_opens_at, v_closes_at
      FROM public.session_submission_window(p_session_id) w;
    IF v_opens_at IS NULL THEN
      RAISE EXCEPTION 'Session not found';
    END IF;
    IF now() < v_opens_at THEN
      RAISE EXCEPTION 'SuccessWork for this session opens %', v_opens_at;
    END IF;
    IF now() >= v_closes_at THEN
      RAISE EXCEPTION 'SuccessWork submissions for this session closed on %', v_closes_at;
    END IF;
  END IF;
  SELECT EXISTS(
    SELECT 1 FROM public.attendance_logs a
    WHERE a.user_id = v_uid AND a.session_id = p_session_id
  ) INTO v_survey_done;
  IF NOT v_survey_done THEN
    RAISE EXCEPTION 'Complete the Session Survey first to unlock SuccessWork for this session';
  END IF;
  IF v_profile.role <> 'admin' AND public.is_track_locked(v_session.track_label) THEN
    RAISE EXCEPTION 'This Masterclass has concluded and points are locked';
  END IF;
  v_tz := COALESCE(NULLIF(trim(p_timezone), ''), v_profile.timezone, 'America/Los_Angeles');
  UPDATE public.profiles SET timezone = v_tz WHERE id = v_uid;
  SELECT starts_at INTO v_next_start
    FROM public.sessions
    WHERE track_label = v_session.track_label
      AND session_number = v_session.session_number + 1
    LIMIT 1;
  IF v_next_start IS NOT NULL THEN
    v_due_local := (((v_next_start AT TIME ZONE v_tz)::date - INTERVAL '1 day' + TIME '21:00:00') AT TIME ZONE v_tz);
  ELSE
    v_due_local := (((v_session.starts_at AT TIME ZONE v_tz)::date + INTERVAL '6 days' + TIME '21:00:00') AT TIME ZONE v_tz);
  END IF;
  v_on_time := now() <= v_due_local;
  v_points := 100 + CASE WHEN v_on_time THEN 50 ELSE 0 END;
  INSERT INTO public.successwork_submissions (user_id, session_id, track_label, notes_text, storage_object_path, is_on_time, points_awarded, disclaimer_accepted)
  VALUES (v_uid, p_session_id, v_session.track_label, NULLIF(trim(COALESCE(p_notes_text, '')), ''), p_storage_path, v_on_time, v_points, true);
  RETURN jsonb_build_object('ok', true, 'points_awarded', v_points, 'on_time', v_on_time);
END;
$function$;

DROP FUNCTION IF EXISTS public.submit_homework_entry(text, text, text, boolean);
DROP FUNCTION IF EXISTS public.submit_homework_entry(text, text, text, boolean, text);

-- --------------------------------------------------------------------------
-- Step 7 — get_my_session_successwork (renamed; reads the renamed table).
--   The app's previous-submission box calls this. The old name is dropped.
--   (The EXCEPTION WHEN undefined_table guard is kept from the original.)
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_session_successwork(p_session_id text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_result jsonb;
BEGIN
  SELECT to_jsonb(t) INTO v_result
  FROM public.successwork_submissions t
  WHERE t.user_id = auth.uid() AND t.session_id = p_session_id
  ORDER BY t.created_at DESC
  LIMIT 1;
  RETURN COALESCE(v_result, '{}'::jsonb);
EXCEPTION WHEN undefined_table THEN
  RETURN '{}'::jsonb;
END;
$function$;

DROP FUNCTION IF EXISTS public.get_my_session_homework(text);

-- --------------------------------------------------------------------------
-- Step 8 — admin_update_session (renamed parameter).
--   PostgreSQL does NOT allow renaming an input parameter via CREATE OR
--   REPLACE ("cannot change name of input parameter"), so the function is
--   DROPped first and then re-created with p_successwork_prompt. The
--   signature types are unchanged, so no caller breaks (callers pass
--   positionally or by the app's named argument, which is renamed in
--   app.js to match).
--   (It previously wrote ONLY homework_prompt and never touched
--   successwork_prompt; it now writes successwork_prompt.)
-- --------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.admin_update_session(text, text, timestamptz, timestamptz, text, text);

CREATE OR REPLACE FUNCTION public.admin_update_session(p_session_id text, p_title text, p_starts_at timestamp with time zone, p_ends_at timestamp with time zone, p_zoom_join_url text, p_successwork_prompt text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_clean_zoom TEXT := NULLIF(trim(COALESCE(p_zoom_join_url, '')), '');
  v_meeting_id TEXT;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND role = 'admin') THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  IF p_ends_at <= p_starts_at THEN
    RAISE EXCEPTION 'End time must be after start time';
  END IF;
  v_meeting_id := substring(COALESCE(v_clean_zoom, '') FROM '/j/([0-9]+)');
  UPDATE public.sessions
  SET title = trim(p_title),
      starts_at = p_starts_at,
      ends_at = p_ends_at,
      zoom_join_url = COALESCE(v_clean_zoom, ''),
      zoom_meeting_id = v_meeting_id,
      successwork_prompt = trim(COALESCE(p_successwork_prompt, ''))
  WHERE id = p_session_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session % not found', p_session_id;
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', p_session_id);
END;
$function$;

-- --------------------------------------------------------------------------
-- Step 9 — admin_list_successwork_submissions (renamed; re-pointed to the
--   renamed table and the successwork_prompt column). The old name is
--   dropped. (The app's admin "Review SuccessWork" modal calls this.)
--   BUG FIX (found during scratch verification): the original function
--   selected h.storage_path, but the table has NO storage_path column —
--   the real column is storage_object_path — so the original function
--   errored ("column h.storage_path does not exist") on EVERY call. The
--   renamed function selects sw.storage_object_path AS storage_path, so
--   the output column name the app reads (item.storage_path) is unchanged
--   and the admin review list actually works.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_list_successwork_submissions()
RETURNS TABLE(session_id text, session_title text, starts_at timestamp with time zone, successwork_prompt text, user_id uuid, public_alias text, notes_text text, storage_path text, disclaimer_accepted boolean, submitted_at timestamp with time zone)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND role = 'admin') THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  RETURN QUERY
  SELECT s.id, s.title, s.starts_at, s.successwork_prompt, sw.user_id, p.public_alias, sw.notes_text, sw.storage_object_path AS storage_path, sw.disclaimer_accepted, sw.created_at
  FROM public.successwork_submissions sw
  JOIN public.sessions s ON s.id = sw.session_id
  JOIN public.profiles p ON p.id = sw.user_id
  ORDER BY s.starts_at DESC, sw.created_at DESC;
END;
$function$;

DROP FUNCTION IF EXISTS public.admin_list_homework_submissions();

-- --------------------------------------------------------------------------
-- Step 10 — public_leaderboard + public_leaderboard_enriched WITHOUT
--   streak_count. CREATE OR REPLACE VIEW cannot remove a column, so both
--   views are dropped first and recreated (the enriched view depends on
--   the base view, so it goes first). The verified-only filter from file
--   02 is kept. The score sum now reads the renamed
--   successwork_submissions table. The rank tiebreak is now
--   ORDER BY score DESC, internal_id.
--   NOTE: between the DROP and the CREATE in this transaction, the views
--   briefly do not exist — the whole file runs inside one transaction,
--   so the app never sees the intermediate state.
-- --------------------------------------------------------------------------
DROP VIEW IF EXISTS public.public_leaderboard_enriched;
DROP VIEW IF EXISTS public.public_leaderboard;

CREATE VIEW public.public_leaderboard AS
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
       + COALESCE((SELECT sum(sw.points_awarded) AS sum FROM successwork_submissions sw WHERE sw.user_id = et.internal_id AND sw.track_label = et.track_label), 0::bigint)
       + COALESCE((SELECT sum(b.points_awarded) AS sum FROM bonus_points_logs b WHERE b.user_id = et.internal_id AND b.track_label = et.track_label), 0::bigint) AS score,
    (EXISTS (SELECT 1 FROM live_checkins lc JOIN sessions s ON s.id = lc.session_id WHERE lc.user_id = et.internal_id AND s.track_label = et.track_label AND now() >= (s.starts_at - '00:15:00'::interval) AND now() <= (s.ends_at + '00:15:00'::interval))) AS is_checked_in_live
  FROM expanded_tracks et
)
SELECT public_alias AS alias, track_label, score::integer AS score,
  rank() OVER (PARTITION BY track_label ORDER BY track_points.score DESC, internal_id)::integer AS rank,
  is_track_locked(track_label) AS is_final_locked,
  is_checked_in_live
FROM track_points;

CREATE VIEW public.public_leaderboard_enriched AS
SELECT pl.alias, pl.track_label, pl.score, pl.rank, pl.is_final_locked, pl.is_checked_in_live,
  p.avatar_url, p.logo_url, p.company_name
FROM public_leaderboard pl
LEFT JOIN profiles p ON p.public_alias = pl.alias;

-- --------------------------------------------------------------------------
-- Step 11 — get_member_dashboard.
--   File 01's body, with:
--     * 'homework_done' → 'successwork_done' (live session, sessions
--       list, admin all-sessions list), reading successwork_submissions;
--     * 'homework_prompt' → 'successwork_prompt' (sessions list, admin
--       all-sessions list);
--     * per-session window fields added (window_opens_at /
--       window_closes_at, from session_submission_window — the client
--       uses these as the single source of truth, because it cannot see
--       the next masterclass start that caps the window);
--     * standings drop 'streak_count' (the view no longer has it);
--     * survey_open still uses session_submission_window (the new close
--       applies automatically); checkin_open stays live-only.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_member_dashboard()
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_active_track TEXT;
  v_is_admin BOOLEAN;
  v_is_locked BOOLEAN;
  v_live_session JSONB;
  v_next_session JSONB;
  v_sessions JSONB;
  v_all_sessions JSONB;
  v_standings JSONB;
  v_messages JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid;
  IF NOT FOUND THEN
    INSERT INTO public.profiles (id, email, public_alias, is_adult_verified)
    SELECT u.id, lower(u.email), 'Founder' || floor(1000 + random() * 9000)::int::text, true
    FROM auth.users u WHERE u.id = v_uid
    RETURNING * INTO v_profile;
  END IF;
  v_is_admin := (v_profile.role = 'admin');
  SELECT s.track_label INTO v_active_track
    FROM public.sessions s
    WHERE (v_is_admin OR 'ALL' = ANY(v_profile.assigned_tracks) OR s.track_label = ANY(v_profile.assigned_tracks))
      AND (s.ends_at + INTERVAL '15 minutes') >= now()
    ORDER BY s.starts_at ASC LIMIT 1;
  IF v_active_track IS NULL THEN
    v_active_track := COALESCE(v_profile.assigned_tracks[1], 'Masterclass 5');
  END IF;
  v_is_locked := (NOT v_is_admin) AND public.is_track_locked(v_active_track);
  SELECT jsonb_build_object(
    'id', s.id,
    'title', s.title,
    'starts_at', s.starts_at,
    'ends_at', s.ends_at,
    'window_opens_at', (SELECT w.opens_at FROM public.session_submission_window(s.id) w),
    'window_closes_at', (SELECT w.closes_at FROM public.session_submission_window(s.id) w),
    'zoom_join_url', s.zoom_join_url,
    'checked_in', EXISTS(SELECT 1 FROM public.live_checkins lc WHERE lc.user_id = v_uid AND lc.session_id = s.id),
    'survey_open', EXISTS (SELECT 1 FROM public.session_submission_window(s.id) w WHERE now() >= w.opens_at AND now() < w.closes_at),
    'survey_done', EXISTS(SELECT 1 FROM public.attendance_logs a WHERE a.user_id = v_uid AND a.session_id = s.id),
    'successwork_done', EXISTS(SELECT 1 FROM public.successwork_submissions sw WHERE sw.user_id = v_uid AND sw.session_id = s.id)
  ) INTO v_live_session
  FROM public.sessions s
  WHERE s.track_label = v_active_track
    AND now() BETWEEN (s.starts_at - INTERVAL '15 minutes') AND (s.ends_at + INTERVAL '15 minutes')
  ORDER BY s.starts_at ASC LIMIT 1;
  SELECT jsonb_build_object(
    'id', s.id,
    'track_label', s.track_label,
    'title', s.title,
    'starts_at', s.starts_at,
    'ends_at', s.ends_at,
    'zoom_join_url', CASE WHEN v_is_locked THEN NULL ELSE s.zoom_join_url END
  ) INTO v_next_session
  FROM public.sessions s
  WHERE s.track_label = v_active_track
    AND (s.ends_at + INTERVAL '15 minutes') >= now()
  ORDER BY s.starts_at ASC LIMIT 1;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', s.id,
    'track_label', s.track_label,
    'session_number', s.session_number,
    'title', s.title,
    'starts_at', s.starts_at,
    'ends_at', s.ends_at,
    'window_opens_at', (SELECT w.opens_at FROM public.session_submission_window(s.id) w),
    'window_closes_at', (SELECT w.closes_at FROM public.session_submission_window(s.id) w),
    'next_starts_at', (SELECT ns.starts_at FROM public.sessions ns WHERE ns.track_label = s.track_label AND ns.session_number = s.session_number + 1 LIMIT 1),
    'zoom_join_url', s.zoom_join_url,
    'successwork_prompt', s.successwork_prompt,
    'is_locked', v_is_locked,
    'checkin_open', now() BETWEEN (s.starts_at - INTERVAL '15 minutes') AND (s.ends_at + INTERVAL '15 minutes'),
    'checked_in', EXISTS(SELECT 1 FROM public.live_checkins lc WHERE lc.user_id = v_uid AND lc.session_id = s.id),
    'survey_open', EXISTS (SELECT 1 FROM public.session_submission_window(s.id) w WHERE now() >= w.opens_at AND now() < w.closes_at),
    'survey_done', EXISTS(SELECT 1 FROM public.attendance_logs a WHERE a.user_id = v_uid AND a.session_id = s.id),
    'successwork_done', EXISTS(SELECT 1 FROM public.successwork_submissions sw WHERE sw.user_id = v_uid AND sw.session_id = s.id)
  ) ORDER BY s.starts_at ASC), '[]'::jsonb) INTO v_sessions
  FROM public.sessions s
  WHERE s.track_label = v_active_track;
  IF v_is_admin THEN
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'id', s.id,
      'track_label', s.track_label,
      'session_number', s.session_number,
      'title', s.title,
      'starts_at', s.starts_at,
      'ends_at', s.ends_at,
      'window_opens_at', (SELECT w.opens_at FROM public.session_submission_window(s.id) w),
      'window_closes_at', (SELECT w.closes_at FROM public.session_submission_window(s.id) w),
      'next_starts_at', (SELECT ns.starts_at FROM public.sessions ns WHERE ns.track_label = s.track_label AND ns.session_number = s.session_number + 1 LIMIT 1),
      'zoom_join_url', s.zoom_join_url,
      'successwork_prompt', s.successwork_prompt,
      'is_locked', false,
      'checkin_open', true,
      'checked_in', EXISTS(SELECT 1 FROM public.live_checkins lc WHERE lc.user_id = v_uid AND lc.session_id = s.id),
      'survey_open', true,
      'survey_done', EXISTS(SELECT 1 FROM public.attendance_logs a WHERE a.user_id = v_uid AND a.session_id = s.id),
      'successwork_done', EXISTS(SELECT 1 FROM public.successwork_submissions sw WHERE sw.user_id = v_uid AND sw.session_id = s.id)
    ) ORDER BY s.starts_at ASC), '[]'::jsonb) INTO v_all_sessions
    FROM public.sessions s;
  ELSE
    v_all_sessions := '[]'::jsonb;
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'alias', lb.alias,
    'score', lb.score,
    'rank', lb.rank,
    'is_checked_in_live', lb.is_checked_in_live,
    'is_me', (lb.alias = v_profile.public_alias)
  ) ORDER BY lb.rank ASC), '[]'::jsonb) INTO v_standings
  FROM public.public_leaderboard lb
  WHERE lb.track_label = v_active_track;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', m.id,
    'sender_alias', m.sender_alias,
    'subject', m.subject,
    'body', m.body,
    'is_read', m.is_read,
    'created_at', m.created_at
  ) ORDER BY m.created_at DESC), '[]'::jsonb) INTO v_messages
  FROM public.direct_messages m
  WHERE m.recipient_user_id = v_uid
     OR (m.recipient_user_id IS NULL AND (m.target_track = 'ALL' OR m.target_track = v_active_track));
  RETURN jsonb_build_object(
    'alias', v_profile.public_alias,
    'is_admin', v_is_admin,
    'active_track', v_active_track,
    'is_track_locked', v_is_locked,
    'sms_opt_in', v_profile.sms_opt_in,
    'phone_number', COALESCE(v_profile.phone_number, ''),
    'carrier', COALESCE(v_profile.carrier, ''),
    'live_session', v_live_session,
    'next_session', v_next_session,
    'sessions', v_sessions,
    'all_sessions', v_all_sessions,
    'standings', v_standings,
    'messages', v_messages
  );
END;
$function$;

-- --------------------------------------------------------------------------
-- Step 12 — Sessions prompts: backfill successwork_prompt, then drop the
--   old columns.
--   Backfill copies all 114 rows (successwork_prompt is NULL on all of
--   them; homework_prompt is NOT NULL on all of them — see Step 0.1).
--   homework_due_at is dropped too: it is provably unused (no app code
--   and no function references it — verified Dec 6, 2026).
-- --------------------------------------------------------------------------
UPDATE public.sessions
SET successwork_prompt = homework_prompt
WHERE successwork_prompt IS NULL;

ALTER TABLE public.sessions DROP COLUMN homework_prompt;
ALTER TABLE public.sessions DROP COLUMN homework_due_at;

-- --------------------------------------------------------------------------
-- Step 13 — Storage bucket cohort-successwork + renamed policies.
--   The new bucket copies the old bucket's settings exactly (owner,
--   public flag, file-size limit, allowed MIME types) — no guessing.
--   The two cohort-homework policies are recreated against the new bucket
--   with renamed policies (verbatim originals, Dec 6, 2026):
--     'Allow cohort-homework read' | SELECT | qual (bucket_id =
--       'cohort-homework') | with_check NULL
--     'Users upload own homework files' | INSERT | qual NULL |
--       with_check ((bucket_id = 'cohort-homework') AND
--       (storage.foldername(name))[1] = auth.uid()::text)
--   The 'Allow successwork file access' policy (ALL on successwork-files)
--   and the successwork-files bucket itself are NOT touched: the app
--   never uses that bucket, it holds 0 files, and it is out of scope for
--   this rename (candidate for a later cleanup).
--   The old bucket cohort-homework and its policies are NOT dropped by
--   this file — they stay until the files move (see below).
-- --------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, owner, public, file_size_limit, allowed_mime_types)
SELECT 'cohort-successwork', 'cohort-successwork', owner, public, file_size_limit, allowed_mime_types
FROM storage.buckets
WHERE id = 'cohort-homework'
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Allow cohort-successwork read"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'cohort-successwork');

CREATE POLICY "Users upload own SuccessWork files"
  ON storage.objects FOR INSERT
  WITH CHECK ((bucket_id = 'cohort-successwork') AND ((storage.foldername(name))[1] = (auth.uid())::text));

-- FILE MOVE (not SQL — do this in the Dashboard / API after this file runs):
--   The 4 files in cohort-homework must move to cohort-successwork with
--   the SAME object keys. The stored storage_path values are
--   bucket-relative (e.g. "<user-uuid>/MC5-S1-<timestamp>-file.pdf"), so
--   they do NOT need updating — the app will request the same key from
--   the new bucket.
--     1. List the 4 objects:
--          SELECT name FROM storage.objects WHERE bucket_id = 'cohort-homework' ORDER BY name;
--     2. For each object, download it from cohort-homework and upload it
--        to cohort-successwork under the identical key. In the Dashboard:
--        Storage → cohort-homework → download each file; then Storage →
--        cohort-successwork → Upload, keeping the same path (upload into
--        the same user-id folder with the same file name). Or use the
--        Storage API / a script with the service-role key to copy each
--        object to the same key in the new bucket. (A raw SQL copy of the
--        storage.objects rows does NOT move the file bytes — the bytes
--        live in the storage backend, so the move must go through the
--        Storage API / Dashboard.)
--     3. Verify the move:
--          SELECT bucket_id, count(*) FROM storage.objects
--          WHERE bucket_id IN ('cohort-homework', 'cohort-successwork') GROUP BY bucket_id;
--        Expect 4 in cohort-successwork. Then open each file from the new
--        bucket (a signed URL from the app's previous-submission box, or
--        the Dashboard preview) and confirm it downloads.
--     4. Only after verifying all 4 files open from the new bucket,
--        delete the old copies via the Dashboard / Storage API (which
--        removes both the row and the bytes — a raw SQL DELETE would
--        orphan the bytes), then drop the old bucket and its policies.
--        The two DROP POLICY statements run in the SQL Editor. The
--        bucket itself can NOT be deleted by SQL (DELETE FROM
--        storage.buckets fails with 42501 — storage.protect_delete());
--        delete it via Dashboard > Storage > Edit bucket > Delete bucket
--        (Storage API), after the policies are dropped:
--          DROP POLICY IF EXISTS "Allow cohort-homework read" ON storage.objects;
--          DROP POLICY IF EXISTS "Users upload own homework files" ON storage.objects;
--          (Then delete the bucket in the Dashboard — NOT by SQL.)
--        (Run those by hand after the move is verified — NOT in this file.)

-- --------------------------------------------------------------------------
-- Step 14 — Points recalculation to the new rules.
--   Survey points become a flat 100 (the +25 is gone). SuccessWork points
--   are 100 + 50 if on-time (recomputed from the stored is_on_time flag).
--   Today both UPDATEs affect 0 rows (the tables are empty — Step 0.2);
--   they are included so the migration is correct for any rows created
--   before it runs. Test bonus rows are cleared in Step 14b (owner
--   decision Dec 6, 2026).
-- --------------------------------------------------------------------------
UPDATE public.attendance_logs SET points_awarded = 100;

UPDATE public.successwork_submissions
SET points_awarded = 100 + CASE WHEN is_on_time THEN 50 ELSE 0 END;

-- --------------------------------------------------------------------------
-- Step 14b — Clear test bonus rows (owner decision Dec 6, 2026).
--   The leaderboard scores (149 / 63 / 50) are bonus_points_logs rows the
--   owner added by hand as test numbers (FFCDC_Admin 99, TestUser1 13,
--   TestUser2 0, TestCompany123 0 — see the Step 0.3 pre-flight SELECT).
--   The accounts are all test accounts the owner plans to delete soon.
--   After this DELETE every leaderboard score is the 50 base only, until
--   real work is completed. (Previously an OPTIONAL block after COMMIT;
--   applied here inside the transaction per the owner's decision.)
-- --------------------------------------------------------------------------
DELETE FROM public.bonus_points_logs
WHERE user_id IN (
  SELECT id FROM public.profiles
  WHERE public_alias IN ('FFCDC_Admin', 'TestUser1', 'TestUser2', 'TestCompany123')
);

-- Verify the clear (expect all 0).
SELECT p.public_alias, COALESCE(sum(b.points_awarded), 0) AS bonus_total
FROM public.profiles p LEFT JOIN public.bonus_points_logs b ON b.user_id = p.id
GROUP BY p.public_alias ORDER BY p.public_alias;

-- --------------------------------------------------------------------------
-- Step 15 — Verification (read-only). These run inside the transaction,
--   just before COMMIT, so they show the post-migration state.
--   NOTE: the RPCs raise 'Authentication required' when called from the
--   SQL Editor (auth.uid() is null there) — that is expected, not a
--   failure. Live behaviour must be tested in the app as a member.
-- --------------------------------------------------------------------------
-- 15.1 Window for every Masterclass 5 session (new rule):
--      opens_at = that session's starts_at;
--      closes_at = MIN(last session starts_at + 7 days, next masterclass
--      first starts_at). For MC5 the last start is Tue Mar 2, 2027 (+7d
--      is Tue Mar 9) and the next masterclass (MC6) starts Tue Mar 9, so
--      closes_at should be Mar 9 for every MC5 session.
SELECT s.id, s.session_number, s.starts_at, w.opens_at, w.closes_at, w.is_last_session
FROM public.sessions s
CROSS JOIN LATERAL public.session_submission_window(s.id) w
WHERE s.track_label = 'Masterclass 5'
ORDER BY s.starts_at;
-- 15.2 is_track_locked matches the new window close (expect 'f' while MC5 sessions are upcoming).
SELECT public.is_track_locked('Masterclass 5') AS mc5_locked;
-- 15.3 Renamed functions exist; old names are gone (expect: the new names
--     present, the old names absent).
SELECT proname, pg_get_function_identity_arguments(oid) AS args
FROM pg_proc
WHERE proname IN ('submit_successwork_entry', 'submit_homework_entry', 'get_my_session_successwork',
                  'get_my_session_homework', 'admin_list_successwork_submissions', 'admin_list_homework_submissions',
                  'submit_session_successwork', 'admin_update_session')
  AND prokind <> 'a'
ORDER BY proname, args;
-- 15.4 Tables: successwork_submissions exists (renamed); homework_submissions is gone.
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public' AND table_name IN ('successwork_submissions', 'homework_submissions')
ORDER BY table_name;
-- 15.5 Sessions prompts: all 114 backfilled; homework_prompt and homework_due_at columns are gone.
SELECT count(*) AS sessions_rows,
  count(*) FILTER (WHERE successwork_prompt IS NOT NULL) AS sw_prompt_present
FROM public.sessions;
SELECT column_name FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'sessions'
  AND column_name IN ('successwork_prompt', 'homework_prompt', 'homework_due_at');
-- 15.6 No "homework" or "streak" identifiers remain (expect 0 in every count).
SELECT count(*) AS homework_refs_in_function_defs
FROM pg_proc
WHERE prokind <> 'a' AND pg_get_functiondef(oid) ILIKE '%homework%';
SELECT count(*) AS streak_refs_in_function_defs
FROM pg_proc
WHERE prokind <> 'a' AND pg_get_functiondef(oid) ILIKE '%streak%';
SELECT count(*) AS homework_or_streak_in_view_defs
FROM pg_views
WHERE schemaname = 'public' AND (definition ILIKE '%homework%' OR definition ILIKE '%streak%');
SELECT count(*) AS homework_or_streak_columns
FROM information_schema.columns
WHERE table_schema = 'public' AND (column_name ILIKE '%homework%' OR column_name ILIKE '%streak%');
SELECT count(*) AS homework_or_streak_constraints
FROM pg_constraint
WHERE conname ILIKE '%homework%' OR conname ILIKE '%streak%';
SELECT count(*) AS homework_or_streak_indexes
FROM pg_indexes
WHERE schemaname = 'public' AND (indexname ILIKE '%homework%' OR indexname ILIKE '%streak%');
-- 15.7 Leaderboard columns (expect: alias, track_label, score, rank, is_final_locked, is_checked_in_live — no streak_count).
SELECT column_name FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'public_leaderboard' ORDER BY ordinal_position;
SELECT column_name FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'public_leaderboard_enriched' ORDER BY ordinal_position;
-- 15.8 Points recalculation (expect 0 rows violating the new rules).
SELECT count(*) AS survey_rows_not_100 FROM public.attendance_logs WHERE points_awarded <> 100;
SELECT count(*) AS successwork_rows_wrong FROM public.successwork_submissions WHERE points_awarded <> 100 + CASE WHEN is_on_time THEN 50 ELSE 0 END;
-- 15.9 Leaderboard still has its verified rows and the verified-only filter still works (expect 0 unverified rows).
SELECT count(*) AS leaderboard_rows FROM public.public_leaderboard;
SELECT count(*) AS unverified_rows_in_leaderboard
FROM public.public_leaderboard lb
WHERE NOT public.is_user_email_confirmed(
  (SELECT p.id FROM public.profiles p WHERE p.public_alias = lb.alias LIMIT 1)
);
-- 15.10 Buckets and policies (expect cohort-successwork exists with the 2 new policies; cohort-homework still has its 4 files until the move).
SELECT id, name, public FROM storage.buckets WHERE id IN ('cohort-homework', 'cohort-successwork');
SELECT policyname, cmd FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname ILIKE '%successwork%';
SELECT bucket_id, count(*) AS objects FROM storage.objects WHERE bucket_id IN ('cohort-homework', 'cohort-successwork') GROUP BY bucket_id;

COMMIT;

-- ============================================================================
-- NOTE — TEST BONUS ROWS: APPLIED as Step 14b inside the transaction
--   (owner decision Dec 6, 2026, 'Clear the test bonus rows'). The DELETE
--   that used to sit here commented out now runs before the Step 15
--   verification SELECTs, so they show the post-clear state (all bonus
--   totals 0, leaderboard scores at the 50 base only).
-- ============================================================================
