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
- PowerShell Regex `$1` Trap: Never use double-quoted `"${1}"` inside `[regex]::Replace()` after an earlier match in the same script — PowerShell expands `$1` itself and can corrupt `index.html` script tags. Always use single-quoted `'$1'` or a match evaluator, and assert `app.min.js` exists in `index.html` before pushing.
- Admin Reset RPC Parity: `admin_clear_user_session_activity` clears `live_checkins`, `attendance_logs`, and `activity_work_submissions`; whenever a table is added to it, update the **Reset Cohort Progress** modal copy, confirm dialog, and toast message in `admin.js` together.

## 8. WCAG 2.2 Level A & AA Accessibility Standards (Established 2026-12-31)

When modifying UI, forms, modals, or styles in this repository, preserve the following rules:

- **Encoding:** Always write files as UTF-8 without BOM. Watch for mojibake in punctuation and symbols (`•`, `–`, `§`).
- **Focus Visible & Not Obscured (`2.4.7`, `2.4.11`):** Keep `html { scroll-padding-bottom: 100px; }` and `*:focus-visible { outline: 3px solid #d97706; outline-offset: 2px; }` in `input.css` so the fixed Cohort Concierge widget never covers focused controls.
- **Modals (`2.1.2`, `2.4.3`, `4.1.2`):** All modals must have `role="dialog"`, `aria-modal="true"`, and `aria-labelledby`, and icon-only close buttons (`×`) must have descriptive `aria-label`s. Add any new modal IDs to `MODAL_IDS` inside `initWcagModalFocus()` in `app.js` so focus trapping and focus restoration continue to work automatically.
- **Accessible Authentication (`3.3.8`):** Do not use `autocomplete="off"` on login/PIN fields or block paste. Keep `autocomplete="current-password"` on `#signInPin` and `autocomplete="one-time-code"` on `#signInOtpInput` and `#signUpOtpCode`.
- **Keyboard File Inputs (`2.1.1`):** Use `class="sr-only"` (never `hidden` / `display: none`) on `<input type="file">` so keyboard users can Tab to the control.
- **Live Regions & Counters (`3.3.2`, `4.1.3`):** Link dynamic counters/helpers to inputs via `aria-describedby` and keep `aria-live="polite"` on `#statNextClass`, `#commentCharCounter`, and `#signUpAliasCounter`.
- **Accordions (`4.1.2`):** Pair every `aria-expanded` toggle button with `aria-controls="<target-panel-id>"`.
- **Build & Verify:** Run `.\build-and-audit.ps1 -DryRun` before pushing, then deploy with `.\build-and-audit.ps1 -CommitMessage "..."`. Hard-refresh (`Ctrl+Shift+R`) after deploy because GitHub Pages uses `Cache-Control: max-age=600`.

## 9. AI Collaboration & Patching Workflow
- **Rollback Safety (Before Every Code Edit):** Always create a local Git tag `rollback-<short-desc>` and copy target files to `_backups\` before editing code, and include the exact one-line rollback command in the final summary.
- **One-Shot Scripts (Pause Before Push):** Deliver edits as copy-pasteable PowerShell scripts starting with `$ErrorActionPreference = "Stop"` and `Set-Location "C:\Projects\passport-community"`, creating a backup in `_backups\` first. Pause after patching + self-audit so `git diff` can be reviewed before deploying.
- **Built-In Self-Audit:** Every patch script must end with a `[PASS]/[FAIL]` check verifying the target markup, handler, or RPC exists (and that `index.html` still loads `app.min.js`) before running `.\build-and-audit.ps1`.
- **Inspect Before Patching:** Never guess element IDs, line numbers, or function signatures—run a short read-only snippet first when unsure.
- **Short by Default, Thorough on Risk:** Keep responses brief, objective, and verified. Only go longer when warning about destructive actions, security, or irreversible state changes.
- **Plain-English Terms (No Trivia):** Name the standard industry term and add one sentence on what it does and why. Skip creator/history trivia unless explicitly asked.
- **Rule of 6 (Scoped):** Apply 1–6 word limits strictly to headers, nav, and button labels. Never sacrifice clarity on destructive-action confirmations, error messages, or `aria-label` accessibility text.
- **Selective Changelog Updates:** Log root-cause bugs and architectural rules in `docs/CHANGELOG_AND_LESSONS.md` (and one-line rules in `AGENTS.md`). Skip routine copy tweaks and minor CSS nudges to prevent context bloat.

### 2027-01-01 Launch & FAQ Concierge Learnings
- **FAQ Concierge Edge Function:** Deployed at `supabase/functions/faq-concierge` (project `fswpydvpmymyfwehzjqp`). Requires `GEMINI_API_KEY` in Supabase Edge Function Secrets (never client code) and CORS locked to `https://leaderboard.foundersfirstcdc.org`. The function verifies a signed-in user JWT itself (logged-out callers get 401 and the client uses the local `knowledge.txt` fallback), so deploy WITHOUT `--no-verify-jwt`: `npx supabase functions deploy faq-concierge --remote=fswpydvpmymyfwehzjqp` (`--project-ref` is deprecated in v4). Never trust client-supplied chat history roles; accept prior user questions only.
- **Local Fallback:** `app.js` uses an 8s `AbortController` timeout and silently falls back to a scored keyword matcher against `./knowledge.txt` (keep `knowledge.txt` UTF-8 without BOM and in sync with the Edge Function prompt).
- **`present.html` Security:** Always pass `company_alias` through `esc()` and avatar URLs through `safeAvatarUrl()` before inserting into `innerHTML`. Include `present.html` in `build-and-audit.ps1` scans.
- **Cache-Busting:** Always include `?v=<timestamp>` on both `app.min.js` (in `index.html`) and `session-window.min.js` (in `app.js`).
- **Git Credential Default:** Local & global `credential.https://github.com.username` set to `dresetar-prog` to prevent Windows GCM prompts. Override per-repo if another account is needed.
- **CLI & Agent Hygiene:** Keep `supabase/.temp/` and `wcag-audit-report.txt` gitignored. Always create a `rollback-<desc>` tag and `_backups\` copy before editing code.