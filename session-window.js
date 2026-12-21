export const PROGRAM_TIME_ZONE = "America/Los_Angeles";
export const OPEN_LEAD_MINUTES = 15;
export const CLOSE_GRACE_MINUTES = 15;

function windowState(opensAt, closesAt, now) {
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime();
  return nowMs < opensAt.getTime() ? "upcoming" : nowMs < closesAt.getTime() ? "open" : "closed";
}

export function getSessionWindowFromServer(opensAtIso, closesAtIso, now = new Date()) {
  const opensAt = new Date(opensAtIso);
  const closesAt = new Date(closesAtIso);
  return { state: windowState(opensAt, closesAt, now), opensAt, closesAt, isLastSession: false };
}

export function getSessionWindow(sessionStartIso, trackStartIsos, now = new Date()) {
  const start = new Date(sessionStartIso);
  const starts = (trackStartIsos || [sessionStartIso])
    .map((s) => new Date(s).getTime())
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => a - b);
  const lastStartMs = starts.length ? starts[starts.length - 1] : start.getTime();
  const isLastSession = start.getTime() === lastStartMs;
  const opensAt = new Date(start.getTime() - OPEN_LEAD_MINUTES * 60 * 1000);
  const closesAt = new Date(lastStartMs + CLOSE_GRACE_MINUTES * 60 * 1000);
  return { state: windowState(opensAt, closesAt, now), opensAt, closesAt, isLastSession };
}

export function formatShortDatePT(iso) {
  return new Date(iso).toLocaleDateString("en-US", {
    timeZone: PROGRAM_TIME_ZONE,
    weekday: "short",
    month: "short",
    day: "numeric"
  });
}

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
  return `${datePart} \u2022 ${timePart}`;
}

export function programTzAbbreviation(date = new Date()) {
  return (
    new Intl.DateTimeFormat("en-US", { timeZone: PROGRAM_TIME_ZONE, timeZoneName: "short" })
      .formatToParts(date)
      .find((p) => p.type === "timeZoneName")?.value || "PT"
  );
}

export function getCheckInWindow(sessionStartIso, sessionEndIso, now = new Date()) {
  const start = new Date(sessionStartIso);
  const end = sessionEndIso ? new Date(sessionEndIso) : new Date(start.getTime() + 90 * 60 * 1000);
  const opensAt = new Date(start.getTime() - OPEN_LEAD_MINUTES * 60 * 1000);
  const closesAt = new Date(end.getTime() + CLOSE_GRACE_MINUTES * 60 * 1000);
  return { state: windowState(opensAt, closesAt, now), opensAt, closesAt };
}