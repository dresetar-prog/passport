# AGENTS.md - Founders First CDC Passport Community

Read this file first before editing, auditing, or deploying anything in this repository.

## 1. Stack & Architecture
- Frontend: Static HTML/JS/CSS (index.html, app.js, admin.js, session-window.js, input.css) minified via esbuild and Tailwind into *.min.js and styles.min.css. Deployed via GitHub Pages (dresetar-prog/passport, branch main) to https://leaderboard.foundersfirstcdc.org/.
- Backend: Supabase project passport-community (fswpydvpmymyfwehzjqp). 12/12 public tables have RLS enabled.
- Security rule: Never query Supabase tables directly from client JS (.from("profiles"), etc.). Always call SECURITY DEFINER RPCs.

## 2. Build, Audit & Deploy Commands
1. Apply any Supabase SQL migrations FIRST (must be idempotent CREATE OR REPLACE).
2. Minify JS after editing app.js, admin.js, or session-window.js:
   npx esbuild app.js --minify --format=esm --outfile=app.min.js
3. Bump ?v=YYYYMMDDHHmmss cache-bust strings in index.html and app.js.
4. Commit, push, and self-audit:
   .\build-and-audit.ps1 -CommitMessage "Concise summary"
   Require [PASS] on static/security audit and Lighthouse 100/100/100/100.

## 3. Settled Rules (Do Not Break)
- Terminology: Unified assignment name is SuccessWork (do not introduce new homework references; legacy DB/UI still uses activity_work_* / Activity).
- Points: Signup = 50; Session Survey = 100 flat (required before SuccessWork); SuccessWork = 100 base + 50 on-time bonus. No streak bonus.
- Availability: Opens at starts_at - 15 minutes; closes last_start_at + 7 days (capped before next masterclass starts). Enforced by public.session_submission_window(p_session_id).
- Leaderboard: Shows verified accounts only (public_leaderboard view joins member_enrollments where show_on_leaderboard = true, status IN ('active','graduated'), and is_user_email_confirmed(p.id)).
- Timezone: Program time is America/Los_Angeles (3:30 PM PT). Always display an explicit timezone label.
- Launch & QA: Masterclass 5 starts Tue, Jan 12, 2027. TEST-QA01 through TEST-QA25 are for QA through Jan 11, 2027. Never delete real founder accounts or FFCDC_Admin.

## 4. Mandatory Checklists by Change Type
- Timing / Open-Close Windows: Update session_submission_window() -> verify callers (submit_activity_work_entry, submit_attendance_checkin, evaluate_module_completion, legacy submit_session_survey) -> sync session-window.js -> update knowledge.txt and Rules Modal.
- Points / Scoring: Update write RPC (ON CONFLICT must never double-award) -> check public_leaderboard -> grep & update UI labels and knowledge.txt.
- Badges / Stamps: Evaluate from get_member_dashboard / evaluate_module_completion -> update both active Profile Passport and Past Cohorts modal (app.js) -> update knowledge.txt.
- Surveys / Exports: Add nullable column to attendance_logs -> update submit_attendance_checkin -> update admin_list_survey_outcomes & admin_export_activity_csv -> update index.html / app.js -> test with a TEST-QA account.

## 5. Living Knowledge Rule (Self-Update on Every Fix)
Whenever you encounter a bug, discover a mismatch, or solve a new issue:
1. Append a dated entry to docs/CHANGELOG_AND_LESSONS.md (Date | Issue | Root Cause | Fix | Verification).
2. Add a single one-line imperative rule to this AGENTS.md only if it prevents a repeat mistake.
3. Keep AGENTS.md under 200 lines. Move long reference material into docs/.
