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

## 6. Infrastructure, Security & Integrity Checklist (Required on Every Audit)
- Keep-Alive: .github/workflows/supabase-keepalive.yml pings /rest/v1/public_leaderboard every 3 days (14:00 UTC) using the SUPABASE_ANON_KEY GitHub Actions secret to prevent Supabase free-tier pausing. Do not remove it.
- Key Rotation: Only the anon/publishable key belongs in client code or GitHub Actions. Never commit service_role keys. If the anon key is rotated, update SUPABASE_ANON_KEY in GitHub -> Settings -> Secrets and variables -> Actions.
- Free-Tier Backups: Supabase free tier has NO automated backups and a 2 GB disk cap (read-only at 95%). Take a manual schema/data backup before any destructive migration or cohort launch.
- SECURITY DEFINER Hygiene: Every new or edited RPC must include SET search_path TO 'public', check auth.uid() immediately, and never authorize admin actions via user_metadata (use profiles.role or server-side helpers).
- Legacy RPC Drift: submit_session_survey still exists alongside submit_attendance_checkin; always verify which RPC the frontend calls and ensure unused RPCs cannot bypass survey gates or session_submission_window().
- Storage Security: Keep cohort-activity-work private with storage.objects policies scoped by auth.uid(); use short-lived signed URLs and enforce upload size limits to prevent disk exhaustion or cross-member leaks.
- Auth Redirect Allowlist: Keep Supabase Auth URL Configuration locked strictly to https://leaderboard.foundersfirstcdc.org/ (no wildcards or stale localhost URLs in production).
- Post-Migration Check: After any SQL change, run Supabase Security Advisor and verify zero tables have rls_enabled = false.

## 7. UI Copy and Writing Rules
- Minimalist Rule of 6: Keep headers, labels, and short sentences to 1 to 6 words where possible.
- Single-Word Headers: Prefer single-word section and tab headers (Rules, Members, Leaderboard, Passport, Admin, Completion, Outcomes).
- Active, Objective Voice: Write clear, concrete, action-oriented American English. Replace vague phrasing (for example, use "Create your account" instead of "Verify your account").
- One Word Per Concept: Use Leaderboard (not Standings), Members (not Directory/Registered Members), Check-in (attendance), Survey (feedback), Activity (assignment), and Badges (Profile tab; keep the passport-stamp theme, Passport Community, and Golden Passport as brand names).
- No Ampersands or Em Dashes: Do not use "&" or em dashes ("—") in UI copy.
- No AI Writing Tells: Follow Wikipedia's "Signs of AI writing" guidelines (no conjunction headers like "A and B", no inflated or promotional tone, no filler words).

- Supabase Auth Listener Guard: In sb.auth.onAuthStateChange, ignore TOKEN_REFRESHED, SIGNED_IN, and INITIAL_SESSION events when currentUserId === session.user.id so refocusing the browser tab does not reset the UI to Home.

- Live Poll Schema: `live_poll_votes` uses `nominee_user_id` (not `nominee_id`) and enforces `UNIQUE (poll_id, voter_user_id)`.
- Test Overrides (Frontend + SQL): When adding override flags (`force_checkin_open`, `force_survey_open`), bypass timer checks in both `app.js` and the backing SQL RPC (`live_workshop_checkin`, etc.).
- Independent Override Saves: Call `set_session_test_overrides` before `admin_update_session` so a missing/drifted RPC never blocks test toggles.
- Admin Modal Lifecycle: Load history/audit lists (like `get_live_poll_history`) on modal open, not inside submit handlers, and guard `finally` blocks before re-enabling locked buttons.
- Presenter Closed & Tie States: Update `#totalVotes` inside `showWinner(tally)`, handle ties with equal bonus-point splits, and keep `live_polls`/`live_poll_votes` in `supabase_realtime` plus a 3s fallback poll.
- Safe Patching: Prefer regex replacements over whitespace-sensitive string `.Replace()` when editing HTML/JS from PowerShell, and always confirm the match printed.
