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

## 2026-12-30 - UI Copy Refactor and Writing Standards
- Standardized UI copy across Home, Masterclass, Leaderboard, Profile, Rules, and Admin Console (no logic or points changes).
- Fixed outdated Rules modal cutoff text ("15 minutes after final workshop starts" -> "7 days after the final class starts").
- Added Section 7 (UI Copy and Writing Rules) to AGENTS.md enforcing Rule of 6, single-word headers, active voice, zero ampersands, no em dashes, and Wikipedia AI-writing avoidance.
- Rollback tag created before edit: backup-before-copy-refactor-20261230.

## 2026-12-30 - Tab-Focus Flicker Fix, Badges Rename, and Home Directory Fade
- Tab-Focus Home Flicker Fix (Commit 2da1989)
  - Root Cause: sb.auth.onAuthStateChange in app.js (line 470) unconditionally called loadAuthenticatedDashboard() whenever Supabase refreshed tokens on browser tab refocus.
  - Fix: Added sameUser guard ignoring TOKEN_REFRESHED, SIGNED_IN, and INITIAL_SESSION for the already-loaded currentUserId.
  - Verification: Lighthouse 100/100/100/100; zero flicker on tab refocus.
- UI Polish & Copy Lessons
  - Renamed Profile "Passport" tab back to "Badges" (kept passport-stamp theme, Passport Community, and Golden Passport intact).
  - Added CSS maskImage vertical dissolve fade on Home Members directory (Row 1 sharp, Row 2 fades above Show All button).
  - Lesson: Always visually audit screenshots after bulk string replacements because inline <strong> tags and HTML entities (&mdash;) can bypass plain-text matches.

---

## Passport Community — Engineering Best Practices & Learnings (Dec 2026)

### 1. Timezone Consistency
- Always pass an explicit `timeZone: "America/Los_Angeles"` to every `toLocaleTimeString`, `toLocaleDateString`, and `Intl.DateTimeFormat` call rather than relying on the browser's local timezone.
- Keep the top sub-bar, Home session cards, and Calendar views aligned on one authoritative timezone (Pacific Time) with an explicit `PST`/`PDT` label so members never misread session start times.

### 2. Notifications & Unread State
- Track unread counts strictly via `!m.is_read` (never total `messages.length`).
- Use optimistic UI updates when a member opens messages: clear the badge, top-bar pill, and unread row highlight (`bg-amber-50/60`) immediately, then persist via `mark_my_messages_read()` RPC in the background.
- On top-bar notification pills nested inside a nav button, call `e.stopPropagation()` and route directly to the target view (`Profile > Settings > Program Messages`) rather than falling through to the parent tab's default view.

### 3. Input Guardrails & Layout Safety
- Set explicit `maxlength` attributes on every free-text `<input>` and `<textarea>` (e.g., Alias `60`, Subject `100`, Message `1,000`, Survey Takeaway `500`, Activity Notes `2,000`, Concierge `300`) to prevent textarea lag, oversized RPC payloads, and runaway SMS segments.
- Pair free-text display containers with `break-words` so long unbroken strings wrap safely without breaking card layouts.
- Mirror critical limits with Postgres `CHECK (char_length(...) <= N)` constraints where backend enforcement matters.

### 4. Supabase Security & Storage Hygiene
- Enforce role checks inside `SECURITY DEFINER` admin RPCs (raising `P0001: Admin access required` for non-admin callers) and verify both via SQL and unauthenticated REST calls.
- Never run direct SQL `DELETE` on `storage.objects`—Supabase blocks it with `protect_delete()` to prevent orphaned disk files. Always delete files via the Storage API or **Dashboard → Storage → Files**.
- After removing legacy features/columns (e.g., `successwork` → `activity_work_done`), verify zero leftover references in both `pg_get_functiondef()` and frontend source files.

### 5. Build, Cache-Bust & Deploy
- Use regex-based replacements (or LF-normalized files) in PowerShell patch scripts so CRLF/LF differences don't cause silent misses.
- Always run `npx esbuild` minification, bump `?v=<timestamp>` cache-bust strings, and deploy via `.\build-and-audit.ps1` to keep Lighthouse at 98–100 across all categories.
- Keep `build-and-audit.ps1`'s `$ProjectRoot` synced to the active local folder path and retain a pre-refactor git rollback tag.

| 2026-12-30 | Live Poll votes showed 0 on closed Winner screen in `present.html` | `totalVotesEl.textContent` only ran in `renderBars(tally)`, skipped when poll loaded closed | Added `totalVotesEl.textContent = entries.reduce(...)` inside `showWinner(tally)` | Verified `2 VOTES CAST` renders on closed poll |
| 2026-12-30 | Live Poll winner did not update automatically without refresh | `live_polls` / `live_poll_votes` missing from `supabase_realtime` publication and no fallback poll | Added both tables to `supabase_realtime` publication and added 3s fallback `loadState()` interval in `present.html` | Verified closed state transitions automatically |
| 2026-12-30 | Live Poll `Past Poll Results` only appeared after launching a new poll and `Launch Live Poll` stayed enabled | History loader and `syncLaunchLock()` were scoped inside `doLaunch()` and `finally` blindly re-enabled `launchBtn` | Loaded `get_live_poll_history` on modal open, added `Votes` (`get_live_poll_votes_detail`) and `Delete` (`delete_live_poll`), and guarded `finally` against `#adminLpActiveBox` | Verified `200 OK` on open, `200 OK` on Votes, `204` on Delete |
| 2026-12-30 | Live Poll tie crowned a single winner in `present.html` | `showWinner(tally)` picked `entries[0]` without checking for equal top vote counts | Updated `showWinner(tally)` via regex to detect ties, render `It's a Tie!` with all tied avatars, and split bonus points equally | Pending re-test on next tied poll |
| 2026-12-30 | Edit Session modal returned `404 PGRST202` on `admin_update_session` and blocked Test Overrides | `public.admin_update_session` signature missing from Supabase schema cache; override RPC ran after it | Moved `set_session_test_overrides` before `admin_update_session` and created matching 10-arg `admin_update_session` RPC | Verified `200 OK` on overrides and `204` on update |
| 2026-12-30 | `live_workshop_checkin` returned 400 despite `force_checkin_open = true` | Frontend honored override flag, but SQL RPC still enforced raw `starts_at - 15m` / `ends_at + 15m` checks | Wrapped timer checks in `IF NOT COALESCE(v_session.force_checkin_open, false) THEN ... END IF;` | Verified `200 OK` on `live_workshop_checkin` and `submit_attendance_checkin` |

| 2026-12-31 | Force Survey Open blocked non-admin submit; duplicate override checkboxes in admin.js; set_session_test_overrides missing search_path/admin guard | submit_attendance_checkin RPC did not check force_survey_open; paste error duplicated editSessForceCheckin/Survey IDs in 5 other admin modals | Added force_survey_open bypass to submit_attendance_checkin, added SET search_path TO 'public' + admin check to set_session_test_overrides, removed duplicate checkbox blocks and redundant RPC call in admin.js | Verified MC5-S1 survey submit (+100 pts, 50->150, 3rd of 25) and confirmed single editSessForceCheckin/Survey ID in admin.js |


| 2026-12-31 | Admin had no quick UI to reset a test user's check-ins, surveys, and activity uploads | No `SECURITY DEFINER` RPC or Member modal control existed; initial version missed `activity_work_submissions` and dropdown only showed MC1-5 | Created/updated `admin_clear_user_session_activity(p_target_user_id, p_track_label, p_session_number)` to clear `live_checkins`, `attendance_logs`, and `activity_work_submissions`; added **Reset Cohort Progress** card (MC15-1 dropdown, defaulting to MC5) in `admin.js` Member modal above Delete Test Account | Verified `0` rows remaining across all tables in Supabase SQL Editor and live UI reset toast (`cde0b91`) |
| 2026-12-31 | Auto cache-busting patch in `build-and-audit.ps1` broke sign-in with 404 on `./  git add20261231120055` | Double-quoted PowerShell regex replacement string expanded `$1` to an earlier regex match (`  git add`), overwriting `app.min.js?v=...` in `index.html` and `app.js` | Restored clean `index.html`, `app.js`, and `admin.js` from `cde0b91`, removed the broken auto cache-bust block from `build-and-audit.ps1`, and redeployed (`a8d0ad9`) | Verified sign-in restored and Lighthouse **100/100/100/100** |



## 2026-12-31 — Live Poll Admin, Build & Debugging Lessons

1. **Always check `admin.min.js` timestamps & `terser` errors:**
   - `build-and-audit.ps1` can report a passing deploy even when `terser` silently fails to rebuild `admin.min.js` (e.g., stray `}` braces breaking `try/catch` blocks).
   - Always check the actual byte size and `LastWriteTime` of `admin.min.js` after every build, or run `npx --yes terser admin.js -c -m -o admin.min.js` directly to surface syntax/parse errors.

2. **Bump the `?v=` cache-buster whenever `admin.min.js` changes:**
   - `app.js`, `app.min.js`, and `index.html` all contain hardcoded `admin.min.js?v=<timestamp>` references.
   - If the browser loads an old `?v=` URL, fixes in `admin.js` will never execute in production.

3. **Keep `window.__loadAdminLpHistory` as a single global definition with global throttle state:**
   - Never define `let _lpHistoryInFlight` / `let _lpHistoryLastRun` inside a function that gets re-invoked; they reset to `false`/`0` on every call and cause infinite polling loops (`get_live_poll_history` spamming 100s of requests/min).
   - Store throttle state globally on `window.__lpHistState` with an in-flight lock and cooldown (1500ms), and use event delegation (`histEl.dataset.delegated = "1"`) for `Votes / View / Delete`.

4. **Match exact Supabase RPC return column names (don't guess):**
   - `get_live_poll_history()` returns `winner_name` (NOT `winner_alias`).
   - `get_live_poll_votes_detail(uuid)` returns `voter_name` and `nominee_name` (NOT `voter_alias` / `nominee_alias`).
   - Always verify with `pg_get_function_result('public.<fn>'::regprocedure)` before wiring UI templates.

5. **Close-poll tally vs. total votes cast:**
   - In a tie, `close_live_poll` returns the top vote count (`1`), not total votes cast (`2`).
   - Query `get_live_poll_votes_detail` and `get_live_poll_candidates` in parallel to display accurate `Poll closed! Votes: <cast> / <eligible>.`.

6. **Auto-refresh dashboard after closing a poll:**
   - Closing a poll updates the DB immediately, but the frontend Leaderboard stays stale until `loadAuthenticatedDashboard()` runs.
   - Expose `window.__refreshDashboard = loadAuthenticatedDashboard;` in `app.js` and call it right after `close_live_poll` succeeds in `admin.js`.

7. **Sticky UI state across live refreshes (`present.html`):**
   - Background poll refreshes can overwrite toggled classes (like `R` to hide/reveal bars). Store toggle state in a persistent flag (e.g., `_barsHidden`).

