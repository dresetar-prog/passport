// Session availability windows for Passport Community.
//
// Pure functions of (session start times, now) — no DOM, no network —
// so they can be unit-tested with arbitrary dates (e.g. `node` with a
// fake `now`). app.js imports these and uses them to render locked /
// open / closed states for the Session Survey and SuccessWork buttons.
//
// The rule (owner decision, Dec 6, 2026): a session's survey and
// homework open as soon as that session starts and stay open until
// the start of the last session of the masterclass. The last session
// itself closes LAST_SESSION_CLOSE_DAYS after it starts — otherwise
// its window would be zero-length ("until the last session starts").
// The window is derived from the session start times in the data, so
// rescheduling a session moves its window automatically.

export const PROGRAM_TIME_ZONE = "America/Los_Angeles";

// How long the LAST session of a masterclass stays open after it
// starts. Every other session closes at the last session's start.
export const LAST_SESSION_CLOSE_DAYS = 7;

/**
 * Availability window for one session's survey + homework.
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
  // The last session closes LAST_SESSION_CLOSE_DAYS after it starts;
  // every other session closes when the last session starts.
  const closesAt = new Date(
    isLastSession
      ? lastStartMs + LAST_SESSION_CLOSE_DAYS * 24 * 60 * 60 * 1000
      : lastStartMs
  );
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  const state = nowMs < start.getTime() ? "upcoming" : nowMs < closesAt.getTime() ? "open" : "closed";
  return { state, opensAt: start, closesAt, isLastSession };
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
