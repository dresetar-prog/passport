-- ============================================================================
-- Passport Community — 00: ORIGINAL definitions (rollback reference ONLY)
-- ============================================================================
-- DO NOT RUN THIS FILE.
--   This file is a commented reference copy of the ORIGINAL Supabase
--   function/view definitions exactly as retrieved read-only from the
--   live project (fswpydvpmymyfwehzjqp) on Dec 6, 2026, before the
--   changes in 01-availability-window.sql and 02-verified-leaderboard.sql.
--   Every definition below is inside a block comment, so this file
--   contains NO executable statements. It exists so the pre-change SQL
--   is always recoverable from the repo.
--
-- TO ROLL BACK a change: copy the definition you need out of its
--   comment block below and run it in the Supabase Dashboard SQL Editor
--   (it is a CREATE OR REPLACE, so it restores the original). Roll back
--   02 before 01 if both were applied, i.e. reverse run order.
--
-- RUN ORDER: 00 is reference only — never run. Run 01, then 02.
-- SOURCE OF TRUTH: /home/hatch/workspace/passport-test/schema-definitions.md
--   (verbatim pg_get_functiondef / pg_get_viewdef output, Dec 6, 2026).
--   The definitions below were extracted verbatim from that file.
--
-- WHAT CHANGES: 01 replaces submit_homework_entry (both overloads),
--   submit_attendance_checkin, and get_member_dashboard, and adds
--   session_submission_window. 02 replaces public_leaderboard, adds
--   is_user_email_confirmed, and updates profiles phone numbers.
--   is_track_locked, live_workshop_checkin and check_email_exists are
--   NOT changed by 01/02; their originals are included here for
--   completeness.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- ORIGINAL: (a) oid 17773, 4 args, older, NO survey gate, NO timezone handling
-- ---------------------------------------------------------------------------
/*
CREATE OR REPLACE FUNCTION public.submit_homework_entry(p_session_id text, p_notes_text text, p_storage_path text, p_disclaimer_accepted boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$ DECLARE v_uid UUID := auth.uid(); v_profile public.profiles%ROWTYPE; v_session public.sessions%ROWTYPE; v_next_start TIMESTAMPTZ; v_on_time BOOLEAN; v_points INT; BEGIN IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF; IF NOT COALESCE(p_disclaimer_accepted, false) THEN RAISE EXCEPTION 'You must accept the submission terms'; END IF; SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid; SELECT * INTO v_session FROM public.sessions WHERE id = p_session_id; IF NOT FOUND THEN RAISE EXCEPTION 'Session not found'; END IF; IF v_profile.role <> 'admin' AND public.is_track_locked(v_session.track_label) THEN RAISE EXCEPTION 'This Masterclass has concluded and points are locked'; END IF; SELECT starts_at INTO v_next_start FROM public.sessions WHERE track_label = v_session.track_label AND session_number = v_session.session_number + 1; v_on_time := now() <= COALESCE(v_next_start, v_session.ends_at + INTERVAL '7 days'); v_points := 100 + CASE WHEN v_on_time THEN 50 ELSE 0 END; INSERT INTO public.homework_submissions (user_id, session_id, track_label, notes_text, storage_object_path, is_on_time, points_awarded, disclaimer_accepted) VALUES (v_uid, p_session_id, v_session.track_label, NULLIF(trim(COALESCE(p_notes_text, '')), ''), p_storage_path, v_on_time, v_points, true); RETURN jsonb_build_object('ok', true, 'points_awarded', v_points, 'on_time', v_on_time); END; $function$
*/

-- ---------------------------------------------------------------------------
-- ORIGINAL: (b) oid 17819, 5 args (p_timezone text DEFAULT NULL), newer, REQUIRES survey first, updates profile timezone
-- ---------------------------------------------------------------------------
/*
CREATE OR REPLACE FUNCTION public.submit_homework_entry(p_session_id text, p_notes_text text, p_storage_path text, p_disclaimer_accepted boolean, p_timezone text DEFAULT NULL::text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$ DECLARE v_uid UUID := auth.uid(); v_profile public.profiles%ROWTYPE; v_session public.sessions%ROWTYPE; v_survey_done BOOLEAN; v_tz TEXT; v_next_start TIMESTAMPTZ; v_due_local TIMESTAMPTZ; v_on_time BOOLEAN; v_points INT; BEGIN IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF; IF NOT COALESCE(p_disclaimer_accepted, false) THEN RAISE EXCEPTION 'You must accept the submission terms'; END IF; SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid; SELECT * INTO v_session FROM public.sessions WHERE id = p_session_id; IF NOT FOUND THEN RAISE EXCEPTION 'Session not found'; END IF; SELECT EXISTS( SELECT 1 FROM public.attendance_logs a WHERE a.user_id = v_uid AND a.session_id = p_session_id ) INTO v_survey_done; IF NOT v_survey_done THEN RAISE EXCEPTION 'Complete the Session Survey first to unlock homework for this session'; END IF; IF v_profile.role <> 'admin' AND public.is_track_locked(v_session.track_label) THEN RAISE EXCEPTION 'This Masterclass has concluded and points are locked'; END IF; v_tz := COALESCE(NULLIF(trim(p_timezone), ''), v_profile.timezone, 'America/Los_Angeles'); UPDATE public.profiles SET timezone = v_tz WHERE id = v_uid; SELECT starts_at INTO v_next_start FROM public.sessions WHERE track_label = v_session.track_label AND session_number = v_session.session_number + 1 LIMIT 1; IF v_next_start IS NOT NULL THEN v_due_local := (((v_next_start AT TIME ZONE v_tz)::date - INTERVAL '1 day' + TIME '21:00:00') AT TIME ZONE v_tz); ELSE v_due_local := (((v_session.starts_at AT TIME ZONE v_tz)::date + INTERVAL '6 days' + TIME '21:00:00') AT TIME ZONE v_tz); END IF; v_on_time := now() <= v_due_local; v_points := 100 + CASE WHEN v_on_time THEN 50 ELSE 0 END; INSERT INTO public.homework_submissions (user_id, session_id, track_label, notes_text, storage_object_path, is_on_time, points_awarded, disclaimer_accepted) VALUES (v_uid, p_session_id, v_session.track_label, NULLIF(trim(COALESCE(p_notes_text, '')), ''), p_storage_path, v_on_time, v_points, true); RETURN jsonb_build_object('ok', true, 'points_awarded', v_points, 'on_time', v_on_time); END; $function$
*/

-- ---------------------------------------------------------------------------
-- ORIGINAL: 2. submit_attendance_checkin (the survey) — oid 17772
-- ---------------------------------------------------------------------------
/*
CREATE OR REPLACE FUNCTION public.submit_attendance_checkin(p_session_id text, p_nps_score smallint, p_feedback_text text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$ DECLARE v_uid UUID := auth.uid(); v_profile public.profiles%ROWTYPE; v_session public.sessions%ROWTYPE; v_prior_count INT; v_points INT; BEGIN IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF; SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid; SELECT * INTO v_session FROM public.sessions WHERE id = p_session_id; IF NOT FOUND THEN RAISE EXCEPTION 'Session not found'; END IF; IF v_profile.role <> 'admin' AND now() < (v_session.ends_at - INTERVAL '15 minutes') THEN RAISE EXCEPTION 'Session survey unlocks 15 minutes before the workshop ends'; END IF; IF v_profile.role <> 'admin' AND public.is_track_locked(v_session.track_label) THEN RAISE EXCEPTION 'This Masterclass has concluded and points are locked'; END IF; IF char_length(trim(COALESCE(p_feedback_text, ''))) < 34 THEN RAISE EXCEPTION 'Feedback must be at least 34 characters'; END IF; SELECT COUNT(*) INTO v_prior_count FROM public.attendance_logs WHERE user_id = v_uid AND track_label = v_session.track_label; v_points := 100 + CASE WHEN v_prior_count >= 1 THEN 25 ELSE 0 END; INSERT INTO public.attendance_logs (user_id, session_id, track_label, nps_score, feedback_text, points_awarded) VALUES (v_uid, p_session_id, v_session.track_label, p_nps_score, trim(p_feedback_text), v_points); RETURN jsonb_build_object('ok', true, 'points_awarded', v_points); END; $function$
*/

-- ---------------------------------------------------------------------------
-- ORIGINAL: 3. live_workshop_checkin — oid 17818 (live attendance; do NOT change timing — stays live-only)
-- ---------------------------------------------------------------------------
/*
CREATE OR REPLACE FUNCTION public.live_workshop_checkin(p_session_id text, p_timezone text DEFAULT NULL::text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$ DECLARE v_uid UUID := auth.uid(); v_session public.sessions%ROWTYPE; BEGIN IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF; SELECT * INTO v_session FROM public.sessions WHERE id = p_session_id; IF NOT FOUND THEN RAISE EXCEPTION 'Session not found'; END IF; IF now() < (v_session.starts_at - INTERVAL '15 minutes') THEN RAISE EXCEPTION 'Live check-in opens 15 minutes before the workshop starts'; END IF; IF now() > (v_session.ends_at + INTERVAL '15 minutes') THEN RAISE EXCEPTION 'Live check-in closed 15 minutes after the workshop ended'; END IF; IF p_timezone IS NOT NULL AND char_length(trim(p_timezone)) > 0 THEN UPDATE public.profiles SET timezone = trim(p_timezone) WHERE id = v_uid; END IF; INSERT INTO public.live_checkins (user_id, session_id, track_label) VALUES (v_uid, p_session_id, v_session.track_label) ON CONFLICT (user_id, session_id) DO UPDATE SET checked_in_at = now(); RETURN jsonb_build_object('ok', true, 'session_id', p_session_id); END; $function$
*/

-- ---------------------------------------------------------------------------
-- ORIGINAL: 4. get_member_dashboard — oid 17771 (6,500 chars)
-- ---------------------------------------------------------------------------
/*
CREATE OR REPLACE FUNCTION public.get_member_dashboard() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$ DECLARE v_uid UUID := auth.uid(); v_profile public.profiles%ROWTYPE; v_active_track TEXT; v_is_admin BOOLEAN; v_is_locked BOOLEAN; v_live_session JSONB; v_next_session JSONB; v_sessions JSONB; v_all_sessions JSONB; v_standings JSONB; v_messages JSONB; BEGIN IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required'; END IF; SELECT * INTO v_profile FROM public.profiles WHERE id = v_uid; IF NOT FOUND THEN INSERT INTO public.profiles (id, email, public_alias, is_adult_verified) SELECT u.id, lower(u.email), 'Founder' || floor(1000 + random() * 9000)::int::text, true FROM auth.users u WHERE u.id = v_uid RETURNING * INTO v_profile; END IF; v_is_admin := (v_profile.role = 'admin'); SELECT s.track_label INTO v_active_track FROM public.sessions s WHERE (v_is_admin OR 'ALL' = ANY(v_profile.assigned_tracks) OR s.track_label = ANY(v_profile.assigned_tracks)) AND (s.ends_at + INTERVAL '15 minutes') >= now() ORDER BY s.starts_at ASC LIMIT 1; IF v_active_track IS NULL THEN v_active_track := COALESCE(v_profile.assigned_tracks[1], 'Masterclass 5'); END IF; v_is_locked := (NOT v_is_admin) AND public.is_track_locked(v_active_track); SELECT jsonb_build_object( 'id', s.id, 'title', s.title, 'starts_at', s.starts_at, 'ends_at', s.ends_at, 'zoom_join_url', s.zoom_join_url, 'checked_in', EXISTS(SELECT 1 FROM public.live_checkins lc WHERE lc.user_id = v_uid AND lc.session_id = s.id), 'survey_open', now() >= (s.ends_at - INTERVAL '15 minutes'), 'survey_done', EXISTS(SELECT 1 FROM public.attendance_logs a WHERE a.user_id = v_uid AND a.session_id = s.id), 'homework_done', EXISTS(SELECT 1 FROM public.homework_submissions h WHERE h.user_id = v_uid AND h.session_id = s.id) ) INTO v_live_session FROM public.sessions s WHERE s.track_label = v_active_track AND now() BETWEEN (s.starts_at - INTERVAL '15 minutes') AND (s.ends_at + INTERVAL '15 minutes') ORDER BY s.starts_at ASC LIMIT 1; SELECT jsonb_build_object( 'id', s.id, 'track_label', s.track_label, 'title', s.title, 'starts_at', s.starts_at, 'ends_at', s.ends_at, 'zoom_join_url', CASE WHEN v_is_locked THEN NULL ELSE s.zoom_join_url END ) INTO v_next_session FROM public.sessions s WHERE s.track_label = v_active_track AND (s.ends_at + INTERVAL '15 minutes') >= now() ORDER BY s.starts_at ASC LIMIT 1; SELECT COALESCE(jsonb_agg( jsonb_build_object( 'id', s.id, 'track_label', s.track_label, 'session_number', s.session_number, 'title', s.title, 'starts_at', s.starts_at, 'ends_at', s.ends_at, 'next_starts_at', ( SELECT ns.starts_at FROM public.sessions ns WHERE ns.track_label = s.track_label AND ns.session_number = s.session_number + 1 LIMIT 1 ), 'zoom_join_url', s.zoom_join_url, 'homework_prompt', s.homework_prompt, 'is_locked', v_is_locked, 'checkin_open', now() BETWEEN (s.starts_at - INTERVAL '15 minutes') AND (s.ends_at + INTERVAL '15 minutes'), 'checked_in', EXISTS(SELECT 1 FROM public.live_checkins lc WHERE lc.user_id = v_uid AND lc.session_id = s.id), 'survey_open', now() >= (s.ends_at - INTERVAL '15 minutes'), 'survey_done', EXISTS(SELECT 1 FROM public.attendance_logs a WHERE a.user_id = v_uid AND a.session_id = s.id), 'homework_done', EXISTS(SELECT 1 FROM public.homework_submissions h WHERE h.user_id = v_uid AND h.session_id = s.id) ) ORDER BY s.starts_at ASC ), '[]'::jsonb) INTO v_sessions FROM public.sessions s WHERE s.track_label = v_active_track; IF v_is_admin THEN SELECT COALESCE(jsonb_agg( jsonb_build_object( 'id', s.id, 'track_label', s.track_label, 'session_number', s.session_number, 'title', s.title, 'starts_at', s.starts_at, 'ends_at', s.ends_at, 'next_starts_at', ( SELECT ns.starts_at FROM public.sessions ns WHERE ns.track_label = s.track_label AND ns.session_number = s.session_number + 1 LIMIT 1 ), 'zoom_join_url', s.zoom_join_url, 'homework_prompt', s.homework_prompt, 'is_locked', false, 'checkin_open', true, 'checked_in', EXISTS(SELECT 1 FROM public.live_checkins lc WHERE lc.user_id = v_uid AND lc.session_id = s.id), 'survey_open', true, 'survey_done', EXISTS(SELECT 1 FROM public.attendance_logs a WHERE a.user_id = v_uid AND a.session_id = s.id), 'homework_done', EXISTS(SELECT 1 FROM public.homework_submissions h WHERE h.user_id = v_uid AND h.session_id = s.id) ) ORDER BY s.starts_at ASC ), '[]'::jsonb) INTO v_all_sessions FROM public.sessions s; ELSE v_all_sessions := '[]'::jsonb; END IF; SELECT COALESCE(jsonb_agg( jsonb_build_object( 'alias', lb.alias, 'score', lb.score, 'streak_count', lb.streak_count, 'rank', lb.rank, 'is_checked_in_live', lb.is_checked_in_live, 'is_me', (lb.alias = v_profile.public_alias) ) ORDER BY lb.rank ASC ), '[]'::jsonb) INTO v_standings FROM public.public_leaderboard lb WHERE lb.track_label = v_active_track; SELECT COALESCE(jsonb_agg( jsonb_build_object( 'id', m.id, 'sender_alias', m.sender_alias, 'subject', m.subject, 'body', m.body, 'is_read', m.is_read, 'created_at', m.created_at ) ORDER BY m.created_at DESC ), '[]'::jsonb) INTO v_messages FROM public.direct_messages m WHERE m.recipient_user_id = v_uid OR (m.recipient_user_id IS NULL AND (m.target_track = 'ALL' OR m.target_track = v_active_track)); RETURN jsonb_build_object( 'alias', v_profile.public_alias, 'is_admin', v_is_admin, 'active_track', v_active_track, 'is_track_locked', v_is_locked, 'sms_opt_in', v_profile.sms_opt_in, 'phone_number', COALESCE(v_profile.phone_number, ''), 'carrier', COALESCE(v_profile.carrier, ''), 'live_session', v_live_session, 'next_session', v_next_session, 'sessions', v_sessions, 'all_sessions', v_all_sessions, 'standings', v_standings, 'messages', v_messages ); END; $function$
*/

-- ---------------------------------------------------------------------------
-- ORIGINAL: 5. is_track_locked — oid 17765
-- ---------------------------------------------------------------------------
/*
CREATE OR REPLACE FUNCTION public.is_track_locked(p_track_label text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$ SELECT COALESCE(now() > (MAX(ends_at) + INTERVAL '1 hour'), false) FROM public.sessions WHERE track_label = p_track_label; $function$
*/

-- ---------------------------------------------------------------------------
-- ORIGINAL: 6. check_email_exists — oid 17977
-- ---------------------------------------------------------------------------
/*
CREATE OR REPLACE FUNCTION public.check_email_exists(p_email text) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path TO 'public', 'auth' AS $function$ SELECT EXISTS ( SELECT 1 FROM auth.users WHERE lower(email) = lower(trim(p_email)) ); $function$
*/

-- ---------------------------------------------------------------------------
-- ORIGINAL: 7. public_leaderboard view (2,016 chars)
-- ---------------------------------------------------------------------------
/*
WITH expanded_tracks AS ( SELECT p.id AS internal_id, p.public_alias, CASE WHEN t.track_label = 'ALL'::text THEN 'Masterclass 5'::text ELSE t.track_label END AS track_label FROM profiles p CROSS JOIN LATERAL unnest(p.assigned_tracks) t(track_label) ), track_points AS ( SELECT DISTINCT et.internal_id, et.public_alias, et.track_label, 50 + COALESCE(( SELECT sum(a.points_awarded) AS sum FROM attendance_logs a WHERE a.user_id = et.internal_id AND a.track_label = et.track_label), 0::bigint) + COALESCE(( SELECT sum(h.points_awarded) AS sum FROM homework_submissions h WHERE h.user_id = et.internal_id AND h.track_label = et.track_label), 0::bigint) + COALESCE(( SELECT sum(b.points_awarded) AS sum FROM bonus_points_logs b WHERE b.user_id = et.internal_id AND b.track_label = et.track_label), 0::bigint) AS score, COALESCE(( SELECT count(*) AS count FROM attendance_logs a WHERE a.user_id = et.internal_id AND a.track_label = et.track_label), 0::bigint)::integer AS streak_count, (EXISTS ( SELECT 1 FROM live_checkins lc JOIN sessions s ON s.id = lc.session_id WHERE lc.user_id = et.internal_id AND s.track_label = et.track_label AND now() >= (s.starts_at - '00:15:00'::interval) AND now() <= (s.ends_at + '00:15:00'::interval))) AS is_checked_in_live FROM expanded_tracks et ) SELECT public_alias AS alias, track_label, score::integer AS score, streak_count, rank() OVER (PARTITION BY track_label ORDER BY track_points.score DESC, streak_count DESC, internal_id)::integer AS rank, is_track_locked(track_label) AS is_final_locked, is_checked_in_live FROM track_points;
*/

-- ---------------------------------------------------------------------------
-- ORIGINAL: 8. public_leaderboard_enriched view (275 chars)
-- ---------------------------------------------------------------------------
/*
SELECT pl.alias, pl.track_label, pl.score, pl.streak_count, pl.rank, pl.is_final_locked, pl.is_checked_in_live, p.avatar_url, p.logo_url, p.company_name FROM public_leaderboard pl LEFT JOIN profiles p ON p.public_alias = pl.alias;
*/

