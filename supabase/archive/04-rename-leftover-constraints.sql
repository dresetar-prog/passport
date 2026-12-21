-- ============================================================================
-- Passport Community — 04: Rename leftover "homework" constraint/index names
-- ============================================================================
-- FOLLOW-UP to file 03 (owner decision Dec 6, 2026).
--   File 03 renamed the table, functions, views and columns, and renamed
--   the primary-key constraint — but five other constraints on the renamed
--   successwork_submissions table kept their original auto-generated
--   names, plus the unique constraint's backing index. The Step 15.6
--   verification (expect 0 homework/streak identifiers in every count)
--   therefore showed constraints = 5 and indexes = 1 on live.
--   This file renames those leftovers. Naming only — no data, no
--   behaviour, no app change. The table is empty and no session is live,
--   so the brief locks are harmless.
--
-- RUN: paste into the Supabase Dashboard SQL Editor for project
--   fswpydvpmymyfwehzjqp and run in one go. All renames are guarded
--   (they only run if the old name still exists), so the file is safe
--   to re-run.
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'homework_submissions_disclaimer_accepted_check') THEN
    ALTER TABLE public.successwork_submissions RENAME CONSTRAINT homework_submissions_disclaimer_accepted_check TO successwork_submissions_disclaimer_accepted_check;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'homework_submissions_points_awarded_check') THEN
    ALTER TABLE public.successwork_submissions RENAME CONSTRAINT homework_submissions_points_awarded_check TO successwork_submissions_points_awarded_check;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'homework_submissions_session_id_fkey') THEN
    ALTER TABLE public.successwork_submissions RENAME CONSTRAINT homework_submissions_session_id_fkey TO successwork_submissions_session_id_fkey;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'homework_submissions_user_id_fkey') THEN
    ALTER TABLE public.successwork_submissions RENAME CONSTRAINT homework_submissions_user_id_fkey TO successwork_submissions_user_id_fkey;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'unique_user_session_homework') THEN
    ALTER TABLE public.successwork_submissions RENAME CONSTRAINT unique_user_session_homework TO unique_user_session_successwork;
  END IF;
END $$;

-- The unique constraint's backing index is renamed with the constraint in
-- PostgreSQL, but rename it explicitly too if it still carries the old name.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'unique_user_session_homework') THEN
    ALTER INDEX public.unique_user_session_homework RENAME TO unique_user_session_successwork;
  END IF;
END $$;

-- Verification (expect 0 in both counts, and the new names present).
SELECT count(*) AS homework_or_streak_constraints
FROM pg_constraint
WHERE conname ILIKE '%homework%' OR conname ILIKE '%streak%';
SELECT count(*) AS homework_or_streak_indexes
FROM pg_indexes
WHERE schemaname = 'public' AND (indexname ILIKE '%homework%' OR indexname ILIKE '%streak%');
SELECT conname FROM pg_constraint WHERE conrelid = 'public.successwork_submissions'::regclass ORDER BY conname;
SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'successwork_submissions' ORDER BY indexname;
