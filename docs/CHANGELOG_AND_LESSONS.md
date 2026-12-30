# Changelog & Lessons Learned - Passport Community

Every AI or human contributor must append a dated entry here after solving a bug or making a schema/deploy change.

## 2026-12-29 - Pre-Launch Full Audit & Remediation (Commits 9316fb0, 5d4ba76)
- Leaderboard Missing Users (Issue 1)
  - Root Cause: handle_new_user() inserted into profiles without creating a member_enrollments row. Because public_leaderboard inner-joins member_enrollments, TEST-QA19 through TEST-QA25 (7 accounts) were invisible.
  - Fix: Updated handle_new_user() to auto-insert into member_enrollments (track_label = 'Masterclass 5', status = 'active', show_on_leaderboard = true) for non-admin signups; backfilled TEST-QA19 through TEST-QA25.
- Server-Side Survey Gate (Issue 4)
  - Root Cause: submit_activity_work_entry() did not check attendance_logs, allowing direct RPC calls to bypass the session survey requirement.
  - Fix: Added IF NOT EXISTS (SELECT 1 FROM public.attendance_logs ...) guard inside submit_activity_work_entry().
- 7-Day Submission Window (Settled Rule #3)
  - Root Cause: session_submission_window() returned last_start_at + INTERVAL '15 minutes' instead of + INTERVAL '7 days'.
  - Fix: Updated session_submission_window() to last_start_at + INTERVAL '7 days'.
- Company Name Truncation (Issue 3)
  - Root Cause: index.html had maxlength="24" on #signUpAlias (DB column profiles.public_alias is unbounded text).
  - Fix: Raised maxlength="60" and added #signUpAliasCounter live counter (0 / 60).
- Welcome Heading Empty Name (Issue 6)
  - Root Cause: app.js rendered empty name when cleanAlias was falsy.
  - Fix: Fallback to "Welcome" when cleanAlias is falsy.
- PIN Retained on Sign-Out (Issue 7)
  - Root Cause: #signInPin used autocomplete="current-password" and logoutBtn did not clear #signInPin.value.
  - Fix: Changed to autocomplete="off" and cleared #signInPin + #signInEmail inside the logoutBtn handler.
- Mobile PIN Placeholder (Issue 8)
  - Fix: Shortened #signUpPin placeholder to "4 digits (e.g., 4829)".
- Past Cohorts Field Mismatches (Issue 9)
  - Root Cause: app.js read session_date, slides_url, workbook_url, and called openRecordingModal(url, title) with two strings instead of a session object.
  - Fix: Added fallbacks to starts_at, slides_pdf_url, workbook_pdf_url, and changed call to openRecordingModal({ recording_url: url, title }).
- Verification Emails (Issue 2)
  - Status: Verified Supabase Auth templates (Confirm sign up and Magic link or OTP) both specify 8-digit codes.
- Database RLS & Schedules (Issue 10)
  - Status: Verified 12/12 public tables have rls_enabled = true. Verified Masterclass 5 (2027-01-12 to 2027-03-02) and Masterclass 6 (2027-03-16 to 2027-05-04) have zero overlap and proper DST handling.

## 2026-12-29 - Keep-Alive Automation & Security Hardening Checklist
- Free-Tier Inactivity Pause Prevention
  - Root Cause: Supabase free-tier projects pause after 7 days of inactivity, which can happen between Masterclass cohorts.
  - Fix: Added .github/workflows/supabase-keepalive.yml (cron: 0 14 */3 * * + workflow_dispatch) sending a read-only GET to /rest/v1/public_leaderboard?select=rank&limit=1 using the SUPABASE_ANON_KEY GitHub Actions secret.
  - Verification: Manual run succeeded (HTTP 200) after adding SUPABASE_ANON_KEY in GitHub Actions Secrets.
- Security & Integrity Checklist Added to AGENTS.md
  - Added mandatory checks for free-tier backups, SECURITY DEFINER search_path/auth.uid(), storage bucket privacy, legacy RPC drift (submit_session_survey), key rotation, Auth redirect allowlist, and Supabase Security Advisor runs after migrations.

## 2026-12-30 - Scaling Baseline, DB Index Audit & Burst Load Test
- Database Optimization Audit (Verified 9.5/10)
  - Total DB size: 12.71 MB (0.6% of Supabase 2 GB free-tier disk cap).
  - Indexes verified across all 7 core tables: activity_work_submissions, attendance_logs, live_checkins, member_enrollments, module_completions, module_engagement_events, and profiles (all have pkey plus composite/unique lookup indexes).
  - Minor note: Harmless duplicate indexes exist (idx_live_checkins_user_session vs unique_user_live_checkin; idx_profiles_public_alias vs profiles_public_alias_key). Leave as-is unless DB grows significantly.
- Frontend Concurrent Burst Test (Verified 7/10)
  - Simulated 50 simultaneous GET requests to https://leaderboard.foundersfirstcdc.org/.
  - Result: 50/50 HTTP 200 | Avg: 441ms | Max: 2224ms (0 errors/timeouts).
- Scaling Decision (Do Not Over-Engineer)
  - No Redis, AWS ECS, or Kubernetes needed for 30-100 founder cohorts.
  - Upgrade trigger: Move to Supabase Pro ($25/mo) for automated daily backups and Supavisor connection pooling if active cohort size approaches ~250+ members or before high-stakes multi-cohort overlap.
