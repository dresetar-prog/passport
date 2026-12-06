-- ============================================================================
-- Passport Community — 01: Server-side session availability window
-- ============================================================================
-- WHAT THIS DOES
--   Enforces the survey + homework availability window inside the
--   database, so the client-side gating in app.js / session-window.js
--   cannot be bypassed by calling the RPCs directly:
--     * a session's survey (submit_attendance_checkin) and homework
--       (submit_homework_entry, BOTH overloads) open at that session's
--       starts_at and stay open until the last session of the same
--       masterclass starts; the last session itself stays open for
--       7 days after it starts (otherwise its window would be
--       zero-length). Derived from sessions.starts_at grouped by
--       track_label — never hardcoded dates, so rescheduling a session
--       moves its window automatically.
--     * get_member_dashboard's per-session survey_open now reflects
--       the same window (checkin_open stays live-only: starts_at-15min
--       to ends_at+15min; admins still see survey_open/checkin_open
--       forced true).
--   Live check-in (live_workshop_checkin) is intentionally NOT changed:
--   it stays live-only (15 min before start to 15 min after end).
--
-- RUN ORDER: 00 is reference only — never run. Run 01, then 02.
--   Run this whole file in the Supabase Dashboard SQL Editor, in one go,
--   against project fswpydvpmymyfwehzjqp. If any statement errors, fix it
--   and re-run the whole file (every statement is CREATE OR REPLACE /
--   read-only SELECT, so re-running is safe).
--
-- WHAT IT ASSUMES (all verified Dec 6, 2026 — see
--   /home/hatch/workspace/passport-test/schema-definitions.md)
--     * public.sessions (id text PK, track_label text, session_number
--       int, starts_at / ends_at timestamptz), UNIQUE(track_label,
--       session_number).
--     * submit_homework_entry exists in TWO overloads (4-arg and 5-arg
--       with p_timezone DEFAULT NULL); the app calls the 5-arg overload
--       (app.js passes p_timezone). The 4-arg overload is also guarded
--       here so it cannot be used as a bypass.
--     * submit_attendance_checkin, get_member_dashboard,
--       is_track_locked exist with the definitions in 00-backup.
--
-- ADMIN BYPASS (decision — documented, not accidental)
--   Admins bypass the window guard, exactly as the existing code already
--   exempts admins from is_track_locked and from the old survey timing
--   gate, and as get_member_dashboard already forces survey_open /
--   checkin_open true for admins. If the guard blocked admins, the
--   dashboard's forced-open flags would lie to them. Admins can still
--   submit a survey / homework at any time (e.g. to test a session).
--
-- KNOWN CONFLICT — OWNER DECISION NEEDED (see "OPTIONAL" at the end)
--   is_track_locked() is deliberately NOT changed here: it locks a track
--   1 hour after the LATEST ends_at in that track. That means the last
--   session's 7-day tail is cut off for non-admins — the track locks
--   ~1 hour after the last session ends, so the window guard's +7 days
--   never takes effect for the last session. Everything else (sessions
--   1–7) is unaffected: their windows close at the last session's start,
--   which is before the lock. See the OPTIONAL section at the end of
--   this file for the one-line change that would make the 7-day tail
--   real, and decide before relying on it.
--
-- BEHAVIOUR NOTES (preserved exactly — do not "fix" while applying)
--   * The survey's old rule (opens at ends_at - 15 min) is REPLACED by
--     the owner's rule (opens at starts_at). Consequence: feedback can
--     now be submitted before the session ends.
--   * Homework still requires the Session Survey first (both overloads
--     now — the 4-arg overload previously had NO survey gate, which was
--     a bypass; adding the gate there is deliberate). Check order in
--     the homework functions is window → survey → track lock, matching
--     the client's pre-check order in app.js (homeworkSubmitForm):
--     a closed/not-yet-open window reports the window error even when
--     the survey is also incomplete, because the survey cannot be
--     completed outside the window either.
--   * Point values are unchanged: survey 100 (+25 if the member has
--     ANY prior attendance_logs row for the track), homework 100 (+50
--     on-time). The +25 is "any prior survey in the track", not a
--     consecutive-session streak — that is pre-existing behaviour.
--   * On-time homework calculation is unchanged in each overload.
--
-- ROLLBACK
--   The original definitions are in 00-backup-originals-2026-12-06.sql
--   (commented reference). To roll back, copy a definition out of that
--   file and run it in the SQL Editor. Roll back 02 before 01 if both
--   were applied.
-- ============================================================================

-- --------------------------------------------------------------------------
-- Step 0 — Pre-flight checks (read-only). Confirm the expected objects
-- exist before changing anything. Expected results are noted inline.
-- --------------------------------------------------------------------------
-- 0.1 Sessions table and the columns the window uses (expect 1 row, 4 cols)
SELECT count(*) AS sessions_rows FROM public.sessions;
SELECT column_name FROM information_schema.columns
WHERE table_schema = 'public' AND table_name = 'sessions'
  AND column_name IN ('id', 'track_label', 'session_number', 'starts_at', 'ends_at');
-- 0.2 Both submit_homework_entry overloads exist (expect 2 rows)
SELECT proname, pg_get_function_identity_arguments(oid) AS args
FROM pg_proc WHERE proname = 'submit_homework_entry' ORDER BY 2;
-- 0.3 The other functions exist (expect 3 rows)
SELECT proname FROM pg_proc
WHERE proname IN ('submit_attendance_checkin', 'get_member_dashboard', 'is_track_locked');

-- --------------------------------------------------------------------------
-- Step 1 — Reusable window function (single source of truth).
--   Mirrors getSessionWindow() in session-window.js — keep the two in
--   sync. SECURITY DEFINER so it works regardless of the caller's table
--   permissions (the RPCs that call it are SECURITY DEFINER too).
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
  )
  SELECT
    t.start_at,
    CASE
      WHEN t.start_at = l.last_start_at THEN l.last_start_at + INTERVAL '7 days'
      ELSE l.last_start_at
    END,
    (t.start_at = l.last_start_at)
  FROM target t, last_start l;
$function$;

COMMENT ON FUNCTION public.session_submission_window(text) IS 'Survey + homework availability window for one session (change-list item 1, Dec 6, 2026): opens at the session starts_at, closes at the last session starts_at of the same track_label; the last session closes 7 days after it starts. Mirrors getSessionWindow() in session-window.js — keep the two in sync.';

-- --------------------------------------------------------------------------
-- Step 2 — submit_attendance_checkin (the Session Survey).
--   Original body copied verbatim from 00-backup, except:
--     * the old timing gate (opens at ends_at - 15 min) is REPLACED by
--       the window guard below (admins exempt, as before);
--     * v_opens_at / v_closes_at added to DECLARE.
--   Everything else (auth, feedback >= 34 chars, points 100 + 25 for
--   any prior survey in the track, is_track_locked backstop) is
--   unchanged.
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
  v_prior_count INT;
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
  -- Availability window (item 1). Replaces the old "unlocks 15 minutes
  -- before the workshop ends" gate: the survey now opens at starts_at.
  -- Admins bypass, matching the existing exemptions (see file header).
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
  SELECT COUNT(*) INTO v_prior_count
    FROM public.attendance_logs
    WHERE user_id = v_uid AND track_label = v_session.track_label;
  v_points := 100 + CASE WHEN v_prior_count >= 1 THEN 25 ELSE 0 END;
  INSERT INTO public.attendance_logs (user_id, session_id, track_label, nps_score, feedback_text, points_awarded)
  VALUES (v_uid, p_session_id, v_session.track_label, p_nps_score, trim(p_feedback_text), v_points);
  RETURN jsonb_build_object('ok', true, 'points_awarded', v_points);
END;
$function$;

-- --------------------------------------------------------------------------
-- Step 3 — submit_homework_entry, 4-arg overload (older).
--   Original body copied verbatim from 00-backup, except:
--     * ADDED the survey-first gate (this overload previously had none —
--       calling it directly bypassed the survey requirement);
--     * ADDED the window guard (admins exempt);
--     * v_survey_done / v_opens_at / v_closes_at added to DECLARE.
--   Check order is window → survey → track lock, matching the client's
--   pre-check order in app.js: a closed/not-yet-open window reports
--   the window error even when the survey is also incomplete.
--   Its own on-time rule (next session start, else ends_at + 7 days)
--   and points (100 + 50 on-time) are unchanged.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_homework_entry(p_session_id text, p_notes_text text, p_storage_path text, p_disclaimer_accepted boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_profile public.profiles%ROWTYPE;
  v_session public.sessions%ROWTYPE;
  v_survey_done BOOLEAN;
  v_next_start TIMESTAMPTZ;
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
  -- Availability window (item 1). Admins bypass (see file header).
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
      RAISE EXCEPTION 'Homework for this session opens %', v_opens_at;
    END IF;
    IF now() >= v_closes_at THEN
      RAISE EXCEPTION 'Homework submissions for this session closed on %', v_closes_at;
    END IF;
  END IF;
  -- Survey-first gate (added — this overload previously had none).
  SELECT EXISTS(
    SELECT 1 FROM public.attendance_logs a
    WHERE a.user_id = v_uid AND a.session_id = p_session_id
  ) INTO v_survey_done;
  IF NOT v_survey_done THEN
    RAISE EXCEPTION 'Complete the Session Survey first to unlock homework for this session';
  END IF;
  IF v_profile.role <> 'admin' AND public.is_track_locked(v_session.track_label) THEN
    RAISE EXCEPTION 'This Masterclass has concluded and points are locked';
  END IF;
  SELECT starts_at INTO v_next_start
    FROM public.sessions
    WHERE track_label = v_session.track_label
      AND session_number = v_session.session_number + 1;
  v_on_time := now() <= COALESCE(v_next_start, v_session.ends_at + INTERVAL '7 days');
  v_points := 100 + CASE WHEN v_on_time THEN 50 ELSE 0 END;
  INSERT INTO public.homework_submissions (user_id, session_id, track_label, notes_text, storage_object_path, is_on_time, points_awarded, disclaimer_accepted)
  VALUES (v_uid, p_session_id, v_session.track_label, NULLIF(trim(COALESCE(p_notes_text, '')), ''), p_storage_path, v_on_time, v_points, true);
  RETURN jsonb_build_object('ok', true, 'points_awarded', v_points, 'on_time', v_on_time);
END;
$function$;

-- --------------------------------------------------------------------------
-- Step 4 — submit_homework_entry, 5-arg overload (newer, the one the
--   app calls — app.js passes p_timezone).
--   Original body copied verbatim from 00-backup, except:
--     * ADDED the window guard BEFORE the existing survey-first gate
--       (window → survey → lock, matching the client's pre-check
--       order — see the behaviour note in the file header);
--     * v_opens_at / v_closes_at added to DECLARE.
--   Its timezone handling, 9:00 PM local due calculation and points
--   (100 + 50 on-time) are unchanged.
-- --------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_homework_entry(p_session_id text, p_notes_text text, p_storage_path text, p_disclaimer_accepted boolean, p_timezone text DEFAULT NULL::text)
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
  -- Availability window (item 1). Admins bypass (see file header).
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
      RAISE EXCEPTION 'Homework for this session opens %', v_opens_at;
    END IF;
    IF now() >= v_closes_at THEN
      RAISE EXCEPTION 'Homework submissions for this session closed on %', v_closes_at;
    END IF;
  END IF;
  SELECT EXISTS(
    SELECT 1 FROM public.attendance_logs a
    WHERE a.user_id = v_uid AND a.session_id = p_session_id
  ) INTO v_survey_done;
  IF NOT v_survey_done THEN
    RAISE EXCEPTION 'Complete the Session Survey first to unlock homework for this session';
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
  INSERT INTO public.homework_submissions (user_id, session_id, track_label, notes_text, storage_object_path, is_on_time, points_awarded, disclaimer_accepted)
  VALUES (v_uid, p_session_id, v_session.track_label, NULLIF(trim(COALESCE(p_notes_text, '')), ''), p_storage_path, v_on_time, v_points, true);
  RETURN jsonb_build_object('ok', true, 'points_awarded', v_points, 'on_time', v_on_time);
END;
$function$;

-- --------------------------------------------------------------------------
-- Step 5 — get_member_dashboard.
--   Original body copied verbatim from 00-backup, except the two
--   per-session survey_open expressions (live session + sessions list)
--   now use the window function instead of "now() >= ends_at - 15 min":
--     'survey_open', EXISTS (
--       SELECT 1 FROM public.session_submission_window(s.id) w
--       WHERE now() >= w.opens_at AND now() < w.closes_at
--     ),
--   checkin_open stays live-only (starts_at-15min to ends_at+15min).
--   The admin sessions list keeps survey_open / checkin_open forced
--   true. Everything else is unchanged.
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
    'zoom_join_url', s.zoom_join_url,
    'checked_in', EXISTS(SELECT 1 FROM public.live_checkins lc WHERE lc.user_id = v_uid AND lc.session_id = s.id),
    'survey_open', EXISTS (SELECT 1 FROM public.session_submission_window(s.id) w WHERE now() >= w.opens_at AND now() < w.closes_at),
    'survey_done', EXISTS(SELECT 1 FROM public.attendance_logs a WHERE a.user_id = v_uid AND a.session_id = s.id),
    'homework_done', EXISTS(SELECT 1 FROM public.homework_submissions h WHERE h.user_id = v_uid AND h.session_id = s.id)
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
    'next_starts_at', (SELECT ns.starts_at FROM public.sessions ns WHERE ns.track_label = s.track_label AND ns.session_number = s.session_number + 1 LIMIT 1),
    'zoom_join_url', s.zoom_join_url,
    'homework_prompt', s.homework_prompt,
    'is_locked', v_is_locked,
    'checkin_open', now() BETWEEN (s.starts_at - INTERVAL '15 minutes') AND (s.ends_at + INTERVAL '15 minutes'),
    'checked_in', EXISTS(SELECT 1 FROM public.live_checkins lc WHERE lc.user_id = v_uid AND lc.session_id = s.id),
    'survey_open', EXISTS (SELECT 1 FROM public.session_submission_window(s.id) w WHERE now() >= w.opens_at AND now() < w.closes_at),
    'survey_done', EXISTS(SELECT 1 FROM public.attendance_logs a WHERE a.user_id = v_uid AND a.session_id = s.id),
    'homework_done', EXISTS(SELECT 1 FROM public.homework_submissions h WHERE h.user_id = v_uid AND h.session_id = s.id)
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
      'next_starts_at', (SELECT ns.starts_at FROM public.sessions ns WHERE ns.track_label = s.track_label AND ns.session_number = s.session_number + 1 LIMIT 1),
      'zoom_join_url', s.zoom_join_url,
      'homework_prompt', s.homework_prompt,
      'is_locked', false,
      'checkin_open', true,
      'checked_in', EXISTS(SELECT 1 FROM public.live_checkins lc WHERE lc.user_id = v_uid AND lc.session_id = s.id),
      'survey_open', true,
      'survey_done', EXISTS(SELECT 1 FROM public.attendance_logs a WHERE a.user_id = v_uid AND a.session_id = s.id),
      'homework_done', EXISTS(SELECT 1 FROM public.homework_submissions h WHERE h.user_id = v_uid AND h.session_id = s.id)
    ) ORDER BY s.starts_at ASC), '[]'::jsonb) INTO v_all_sessions
    FROM public.sessions s;
  ELSE
    v_all_sessions := '[]'::jsonb;
  END IF;
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'alias', lb.alias,
    'score', lb.score,
    'streak_count', lb.streak_count,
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
-- Step 6 — Verification (read-only). Run these after Steps 1–5.
--   NOTE: the RPCs raise 'Authentication required' when called from the
--   SQL Editor (auth.uid() is null there) — that is expected, not a
--   failure. Live behaviour must be tested in the app as a member.
-- --------------------------------------------------------------------------
-- 6.1 Window for every Masterclass 5 session. Eyeball it:
--     opens_at = that session's starts_at;
--     closes_at = the LAST session's starts_at (or +7 days for the last
--     session itself, is_last_session = true).
SELECT s.id, s.session_number, s.starts_at, w.opens_at, w.closes_at, w.is_last_session
FROM public.sessions s
CROSS JOIN LATERAL public.session_submission_window(s.id) w
WHERE s.track_label = 'Masterclass 5'
ORDER BY s.starts_at;
-- 6.2 Both homework overloads still exist (expect 2 rows).
SELECT proname, pg_get_function_identity_arguments(oid) AS args
FROM pg_proc WHERE proname = 'submit_homework_entry' ORDER BY 2;
-- 6.3 The window guard is present in all four functions (expect 't' x4).
SELECT proname,
  pg_get_functiondef(oid) ILIKE '%session_submission_window%' AS has_window_guard
FROM pg_proc
WHERE proname IN ('submit_attendance_checkin', 'submit_homework_entry', 'get_member_dashboard')
ORDER BY proname;
-- 6.4 The old survey rule is gone from get_member_dashboard (expect 0).
SELECT position('ends_at - INTERVAL' IN pg_get_functiondef(oid)) AS old_rule_pos
FROM pg_proc WHERE proname = 'get_member_dashboard';

-- --------------------------------------------------------------------------
-- OPTIONAL — OWNER DECISION REQUIRED — DO NOT RUN unless the owner agrees.
--   Conflict: is_track_locked() locks a track 1 hour after the LATEST
--   ends_at in that track. The last session's 7-day tail therefore never
--   takes effect for non-admins: the track locks ~1 hour after the last
--   session ends, and the lock check (kept unchanged above) rejects the
--   survey/homework even though the window guard would allow it. The
--   dashboard has the same cut-off (v_is_locked disables the buttons).
--   Sessions 1–7 are unaffected — their windows close at the last
--   session's start, before the lock.
--   If the owner wants the last session's 7-day tail to be real, change
--   is_track_locked so the track locks when the last window closes
--   (last starts_at + 7 days) instead of last ends_at + 1 hour:
-- --------------------------------------------------------------------------
-- CREATE OR REPLACE FUNCTION public.is_track_locked(p_track_label text)
-- RETURNS boolean
-- LANGUAGE sql STABLE SECURITY DEFINER
-- SET search_path TO 'public'
-- AS $function$
--   SELECT COALESCE(now() > (MAX(starts_at) + INTERVAL '7 days'), false)
--   FROM public.sessions
--   WHERE track_label = p_track_label;
-- $function$;
--   (Then verify: SELECT public.is_track_locked('Masterclass 5');)
--   Until/unless this is applied, the effective close for the last
--   session is the track lock (last ends_at + 1 hour), not +7 days.
-- ============================================================================
