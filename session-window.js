// Session availability windows for Passport Community.
//
// Pure functions of (session start times, now) — no DOM, no network —
// so they can be unit-tested with arbitrary dates (e.g. `node` with a
// fake `now`). app.js imports these and uses them to render locked /
// open / closed states for the Session Survey and SuccessWork buttons.
//
// The rule (owner decision, Dec 6, 2026, revised): a session's survey and
// SuccessWork open as soon as that session starts and stay open until
// one week after the last session of the masterclass starts — but never
// past the start of the next masterclass. The close is
// MIN(last session start + 7 days, next masterclass first start).
// The client only receives its own track's sessions, so it cannot see
// the next masterclass start: the server computes each session's exact
// window and sends it in the dashboard payload (window_opens_at /
// window_closes_at). getSessionWindowFromServer() builds the state from
// those server values and is the single source of truth.
// getSessionWindow() is the local fallback, used only when the server
// fields are absent: it uses last session start + 7 days as the close
// (the uncapped close), because the next-masterclass cap is not visible
// client-side.

export const PROGRAM_TIME_ZONE = "America/Los_Angeles";

// How long after the last session starts every session's window stays
// open (the uncapped close; the server also applies the next-masterclass
// cap, which the client cannot see).
export const WINDOW_CLOSE_DAYS = 7;

function windowState(opensAt, closesAt, now) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  return nowMs < opensAt.getTime() ? "upcoming" : nowMs < closesAt.getTime() ? "open" : "closed";
}

/**
 * Availability window for one session's survey + SuccessWork, from
 * server-computed values (single source of truth).
 *
 * @param {string} opensAtIso - ISO open instant from the server.
 * @param {string} closesAtIso - ISO close instant from the server.
 * @param {Date} [now=new Date()] - The moment to evaluate (injectable for tests).
 * @returns {{ state: "upcoming" | "open" | "closed", opensAt: Date, closesAt: Date, isLastSession: boolean }}
 */
export function getSessionWindowFromServer(opensAtIso, closesAtIso, now = new Date()) {
  const opensAt = new Date(opensAtIso);
  const closesAt = new Date(closesAtIso);
  // isLastSession is not determinable from the server window alone, and
  // nothing in the app reads it — it is kept only so the return shape
  // matches getSessionWindow().
  return { state: windowState(opensAt, closesAt, now), opensAt, closesAt, isLastSession: false };
}

/**
 * Availability window for one session's survey + SuccessWork — local
 * fallback when the server window fields are absent.
 *
 * @param {string} sessionStartIso - ISO start of the session in question.
 * @param {string[]} trackStartIsos - ISO starts of all sessions in the
 *   same masterclass track (used to find the last session's start).
 * @param {Date} [now=new Date()] - The moment to evaluate (injectable for tests).
 * @returns {{ state: "upcoming" | "open" | "closed", opensAt: Date, closesAt: Date, isLastSession: boolean }}
 */
export function getSessionWindow(sessionStartIso, trackStartIsos, now = new Date()) {
  const start = new Date(sessionStartIso);
  const starts = (trackStartIsos || [sessionStartIso])
    .map((s) => new Date(s).getTime())
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => a - b);
  const lastStartMs = starts.length ? starts[starts.length - 1] : start.getTime();
  const isLastSession = start.getTime() === lastStartMs;
  // Every session closes one week after the last session starts. (The
  // server also caps the close at the next masterclass start, which the
  // client cannot see — see the header comment.)
  const closesAt = new Date(lastStartMs + WINDOW_CLOSE_DAYS * 24 * 60 * 60 * 1000);
  return { state: windowState(start, closesAt, now), opensAt: start, closesAt, isLastSession };
}

/** Short date in program time, e.g. "Tue, Jan 12". */
export function formatShortDatePT(iso) {
  return new Date(iso).toLocaleDateString("en-US", {
    timeZone: PROGRAM_TIME_ZONE,
    weekday: "short",
    month: "short",
    day: "numeric"
  });
}

/** Full session start in program time, e.g. "Tue, Jan 12, 2027 • 3:30 PM PST". */
export function formatSessionStartPT(iso) {
  const d = new Date(iso);
  const datePart = d.toLocaleDateString("en-US", {
    timeZone: PROGRAM_TIME_ZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric"
  });
  const timePart = d.toLocaleTimeString("en-US", {
    timeZone: PROGRAM_TIME_ZONE,
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short"
  });
  return `${datePart} • ${timePart}`;
}

/** Timezone abbreviation for a date in program time, e.g. "PST" / "PDT". */
export function programTzAbbreviation(date = new Date()) {
  return (
    new Intl.DateTimeFormat("en-US", { timeZone: PROGRAM_TIME_ZONE, timeZoneName: "short" })
      .formatToParts(date)
      .find((p) => p.type === "timeZoneName")?.value || "PT"
  );
}
