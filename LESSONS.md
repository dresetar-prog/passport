# Engineering & AI Lessons Learned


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
