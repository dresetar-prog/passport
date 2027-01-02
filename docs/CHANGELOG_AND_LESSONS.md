# Changelog & Lessons Learned — Passport Community

Every AI or human contributor must read this file and append a dated entry after solving a bug or making a schema/deploy change.

## Working Preferences for AI Contributors

- **Review before changing:** Inspect all relevant local files first and verify fidelity with GitHub and Supabase (actual schemas, RPC return columns, timestamps, and live behavior) before proposing or applying edits. Never guess function signatures, column names, or file states.
- **Minimalist & efficient design:** Favor simple, direct, single-purpose fixes. Avoid over-engineering, unnecessary abstractions, duplicate handlers, or speculative refactors.

---

## Core Engineering & Build Rules

- **Always verify `admin.min.js` rebuilds & `terser` errors:** `build-and-audit.ps1` can report a passing deploy even when `terser` silently fails to rebuild `admin.min.js` (e.g., stray `}` braces breaking `try/catch` blocks). Check byte size and `LastWriteTime` after every build, or run `npx --yes terser admin.js -c -m -o admin.min.js` directly.
- **Bump `?v=` cache-busters on every JS change:** `app.js`, `app.min.js`, and `index.html` reference `admin.min.js?v=<timestamp>`. If the query string isn't bumped, browsers keep running stale code.
- **PowerShell patch safety:** Use regex-based replacements (or LF-normalized files) so CRLF/LF differences don't cause silent misses. Avoid double-quoted regex replacements containing `$1`, which PowerShell can expand unexpectedly.
- **Keep `build-and-audit.ps1` synced:** Keep `$ProjectRoot` matched to the active local folder and retain a pre-refactor git rollback tag.
- **Match exact Supabase RPC columns:** Always verify with `pg_get_function_result('public.<fn>'::regprocedure)` before wiring UI templates.
- **Global throttle & event delegation:** Keep `window.__loadAdminLpHistory` as a single global definition using `window.__lpHistState` (in-flight lock + 1500ms cooldown) and delegated click handling (`histEl.dataset.delegated = "1"`). Never store throttle flags as local `let` variables inside a re-invoked function.
- **Timezone, notifications, input guardrails & security:** Maintain consistent timezone handling, clean unread notification state, layout-safe input limits, RLS on all public tables, `SECURITY DEFINER` `search_path` + admin/auth checks, and run Supabase Security Advisor after migrations.

---

## 2026-12-31 — Live Poll Admin, Build & Reset Tooling

- **Infinite `get_live_poll_history` loop & stale `admin.min.js`:** Removed stray closing braces before `catch (err)` in `admin.js` that broke `terser`, moved throttle state to global `window.__lpHistState`, rebuilt `admin.min.js`, and bumped `?v=` cache-busters.
- **RPC column name mismatches in Live Poll modal:** Updated `admin.js` to match actual Supabase return columns: `winner_name` (from `get_live_poll_history`), and `voter_name` / `nominee_name` (from `get_live_poll_votes_detail`).
- **Accurate close-poll tally:** In a tie, `close_live_poll` returns the top vote count rather than total cast. Updated the close handler to query `get_live_poll_votes_detail` and `get_live_poll_candidates` in parallel and display `Poll closed! Votes: <cast> / <eligible>.`.
- **Auto-refresh Leaderboard on poll close:** Exposed `window.__refreshDashboard = loadAuthenticatedDashboard;` in `app.js` and invoked it immediately after `close_live_poll` succeeds in `admin.js`.
- **Sticky `R` hide/reveal in `present.html`:** Added persistent `_barsHidden` flag so background live vote refreshes don't overwrite the toggled state.
- **Admin Force Survey Open & overrides:** Added `force_survey_open` bypass to `submit_attendance_checkin`, added `SET search_path TO 'public'` + admin check to `set_session_test_overrides`, and removed duplicate override checkboxes in `admin.js`.
- **Reset Cohort Progress tool (`cde0b91`):** Added `admin_clear_user_session_activity(p_target_user_id, p_track_label, p_session_number)` and Member modal reset card (MC15-1 dropdown) clearing `live_checkins`, `attendance_logs`, and `activity_work_submissions`.
- **Auto cache-bust incident (`a8d0ad9`):** Reverted a double-quoted PowerShell `$1` regex bug in `build-and-audit.ps1` that broke `app.min.js?v=...` and restored Lighthouse **100/100/100/100**.

---

## 2026-12-30 — Live Poll, Overrides, Load Test & UI

- **Closed-poll total votes (`present.html`):** Moved `totalVotesEl.textContent` update into `showWinner(tally)` so closed polls don't show `0`.
- **Realtime poll updates:** Added `live_polls` and `live_poll_votes` to `supabase_realtime` publication and added a 3s fallback `loadState()` interval in `present.html`.
- **Past Poll Results & launch lock:** Loaded `get_live_poll_history` on modal open, added `Votes` / `View` / `Delete` actions, and guarded launch button re-enabling against `#adminLpActiveBox`.
- **Tie detection (`present.html`):** Updated `showWinner(tally)` to detect equal top vote counts, display `It's a Tie!`, and split bonus points equally.
- **`admin_update_session` `404 PGRST202`:** Reordered `set_session_test_overrides` before `admin_update_session` and created matching 10-arg RPC.
- **`live_workshop_checkin` override bypass:** Wrapped raw `starts_at - 15m` / `ends_at + 15m` checks with `IF NOT COALESCE(v_session.force_checkin_open, false)`.
- **Scaling, UI copy & polish:** Completed scaling baseline / DB index audit / burst load test, UI copy refactor, tab-focus flicker fix, Badges rename, and Home Directory fade.

---

## 2026-12-29 — Pre-Launch Audit, Keep-Alive & Security Hardening

- **Leaderboard missing users (Issue 1):** Updated `handle_new_user()` to auto-insert into `member_enrollments` (`Masterclass 5`, `active`, `show_on_leaderboard = true`); backfilled `TEST-QA19` through `TEST-QA25`.
- **Server-side survey gate (Issue 4):** Added `attendance_logs` existence check inside `submit_activity_work_entry()`.
- **7-day submission window:** Updated `session_submission_window()` from `+ INTERVAL '15 minutes'` to `+ INTERVAL '7 days'`.
- **Auth & UI fixes:** Raised `#signUpAlias` `maxlength` to `60` with live counter; added `"Welcome"` fallback when `cleanAlias` is falsy; set `#signInPin` to `autocomplete="off"` and cleared `#signInPin`/`#signInEmail` on sign-out; shortened `#signUpPin` placeholder; fixed Past Cohorts field fallbacks (`starts_at`, `slides_pdf_url`, `workbook_pdf_url`) and `openRecordingModal` signature.
- **Verification emails, RLS & schedules:** Confirmed Auth templates specify 8-digit codes; verified 12/12 public tables have `rls_enabled = true`; verified Masterclass 5 (`2027-01-12`–`2027-03-02`) and Masterclass 6 (`2027-03-16`–`2027-05-04`) schedules.
- **Keep-alive automation:** Added `.github/workflows/supabase-keepalive.yml` (`cron: 0 14 */3 * *`) using `SUPABASE_ANON_KEY` to prevent free-tier inactivity pauses (verified HTTP 200).

---

## 2027-01-01 — FAQ Concierge Hardening, Ordinals and Tied Ranks

- **Public FAQ endpoint (Issue):** `faq-concierge` was deployed `--no-verify-jwt` with an Origin check that missing or spoofed headers pass, so anyone could call it and burn Gemini quota. Fix: the function verifies the caller's session token against `/auth/v1/user` and returns 401 otherwise; the client falls back to local `knowledge.txt` for logged-out users. Redeploy without `--no-verify-jwt` after merge. Verification: code review plus client fallback path (`!res.ok` returns null); live signed-in and logged-out checks still owed after redeploy.
- **Retry waste and history injection:** Gemini retries cut from 4 attempts with 2s/4s/8s backoff to 2 attempts, 3.5s timeout each, 0.5s backoff, inside the client's 8s abort. Client-supplied `model` history turns are now ignored; prior user questions fold into one user turn. System prompt now says to answer every part of a multi-part question.
- **Ordinal and tied-rank display:** `formatRankLabel` returned "21th"/"22th"/"23th" for ranks over 3, and tied members got distinct sequential ranks with "Tied with #N <one member>" wording. Fix: proper English ordinals and client-side competition ranking (`withCompetitionRanks`, equal scores share a rank) applied to header, leaderboard banner and rows, detail drawer, and Home member modal; banner reads "Tied for #N with X others". Verification: node unit tests for ordinals 1-35 and sample standings.
