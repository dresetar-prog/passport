function notifyNewBadges(unlockedCount) {
  const key = "passport_last_badge_count";
  const prev = Number(localStorage.getItem(key) || "0");
  if (unlockedCount > prev && prev >= 0) {
    localStorage.setItem(key, String(unlockedCount));
    const profileBtn = document.querySelector('[data-tab="profile"], #navProfileBtn');
    if (profileBtn && !profileBtn.querySelector(".new-badge-dot")) {
      const dot = document.createElement("span");
      dot.className = "new-badge-dot badge-shimmer inline-block w-2 h-2 rounded-full ml-1.5 align-middle";
      dot.title = "New badge unlocked";
      profileBtn.appendChild(dot);
    }
    document.getElementById("newBadgePopup")?.remove();
    const pop = document.createElement("div");
    pop.id = "newBadgePopup";
    pop.className = "fixed bottom-20 right-4 z-50 rounded-2xl p-[2px] badge-shimmer shadow-2xl max-w-xs";
    pop.innerHTML = `
      <div class="bg-slate-900 text-white rounded-2xl px-4 py-3 flex items-center gap-3">
        <span class="w-8 h-8 rounded-xl badge-shimmer text-slate-950 font-extrabold text-xs flex items-center justify-center shrink-0">NEW</span>
        <div class="min-w-0">
          <div class="text-xs font-extrabold tracking-tight">New Passport Stamp</div>
          <div class="text-[11px] text-slate-300">View it in Profile under Passport.</div>
        </div>
        <button type="button" id="dismissBadgePop" class="text-slate-400 hover:text-white text-lg font-bold leading-none ml-1">&times;</button>
      </div>
    `;
    document.body.appendChild(pop);
    pop.querySelector("#dismissBadgePop")?.addEventListener("click", () => pop.remove());
    setTimeout(() => pop.remove(), 6500);
  } else if (unlockedCount > 0 && !localStorage.getItem(key)) {
    localStorage.setItem(key, String(unlockedCount));
  }
}

function formatRankLabel(rankNum) {
  const n = Number(rankNum) || 0;
  if (n < 1) return "—";
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  const mod10 = n % 10;
  if (mod10 === 1) return `${n}st`;
  if (mod10 === 2) return `${n}nd`;
  if (mod10 === 3) return `${n}rd`;
  return `${n}th`;
}

// Competition ranking ("1224"): equal scores share one rank number.
// Server standings carry sequential ranks, so recompute from scores here
// and use the result on every rank display (header, banner, rows, cards).
function withCompetitionRanks(rows) {
  const list = Array.isArray(rows) ? rows : [];
  const scores = list.map((r) => Number(r?.score ?? r?.total_points ?? r?.points ?? 0));
  return list.map((row, i) => ({
    ...row,
    rank: 1 + scores.filter((s) => s > scores[i]).length,
    tied_count: scores.filter((s) => s === scores[i]).length
  }));
}
function formatPacingPill(rankNum, scoreNum) {
  const n = Number(rankNum) || 0;
  const s = Number(scoreNum) || 0;
  if (n <= 3) return formatRankLabel(n);
  if (s >= 150) return "On Track";
  if (s >= 100) return "Momentum";
  return "Getting Started";
}

function formatPinForAuth(rawPin) {
  const clean = String(rawPin || "").trim();
  return /^\d{4}$/.test(clean) ? `ff${clean}` : clean;
}

import {
  getSessionWindow,
  getSessionWindowFromServer,
  formatShortDatePT,
  formatSessionStartPT,
  programTzAbbreviation
} from "./session-window.min.js?v=20270101150100";

const SUPABASE_URL = "https://fswpydvpmymyfwehzjqp.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_mDpYRihDcJ9keIYhTObjvw_ABM2DjTp";
const ACTIVE_VIEW_STORAGE_KEY = "ff_active_view_name";
const PROGRAM_SMS_DIGITS = "5044086299";

let supabase = null;
let supabaseInitPromise = null;
let dashboardState = null;
let currentUserId = null;
let adminShowAll = false;
let adminTrackFilter = "ALL";
let knowledgeEntries = null;
let adminModulePromise = null;

async function ensureSupabase() {
  if (supabase) return supabase;
  if (!supabaseInitPromise) {
    supabaseInitPromise = import("https://esm.sh/@supabase/supabase-js@2").then(({ createClient }) => {
      supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });
      return supabase;
    });
  }
  return supabaseInitPromise;
}

function getAdminModule() {
  if (!adminModulePromise) {
    adminModulePromise = import("./admin.min.js?v=20261231170035");
  }
  return adminModulePromise;
}

function debounce(fn, delay = 120) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}

function getUserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Los_Angeles";
  } catch (_e) {
    return "America/Los_Angeles";
  }
}

// Local engagement and private founder momentum store (keyed per user ID)
function getLocalEngagementMap() {
  if (!currentUserId) return {};
  try {
    return JSON.parse(localStorage.getItem(`ff_engagement_${currentUserId}`) || "{}");
  } catch (_e) {
    return {};
  }
}

async function syncServerEngagementAndNotify(sessionId, eventType) {
  if (!sessionId) return;
  try {
    const sb = await ensureSupabase();
    const { data, error } = await sb.rpc("log_module_engagement", {
      p_session_id: sessionId,
      p_event_type: eventType
    });
    if (!error && data?.module_completed) {
      await triggerModuleCompletionEmail(sessionId);
    }
  } catch (_e) {}
}

async function triggerModuleCompletionEmail(sessionId) {
  if (!sessionId) return;
  try {
    const sb = await ensureSupabase();
    const { data: sessionData } = await sb.auth.getSession();
    const token = sessionData?.session?.access_token;
    if (!token) return;
    await fetch(`${SUPABASE_URL}/functions/v1/send-module-completion-email`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ session_id: sessionId })
    });
    showToast("Module Complete! All 5 steps verified and confirmation receipt logged.");
  } catch (_e) {}
}

function recordLocalEngagement(sessionId, eventKey) {
  if (!currentUserId || !sessionId) return;
  try {
    const map = getLocalEngagementMap();
    if (!map[sessionId]) map[sessionId] = {};
    if (!map[sessionId][eventKey]) {
      map[sessionId][eventKey] = new Date().toISOString();
      localStorage.setItem(`ff_engagement_${currentUserId}`, JSON.stringify(map)); syncServerEngagementAndNotify(sessionId, eventKey);
    }
  } catch (_e) {}
}

function getPrivateMomentumMap() {
  if (!currentUserId) return {};
  try {
    return JSON.parse(localStorage.getItem(`ff_momentum_${currentUserId}`) || "{}");
  } catch (_e) {
    return {};
  }
}

function savePrivateMomentumEntry(sessionId, cashTrend, newHires) {
  if (!currentUserId || !sessionId) return;
  try {
    const map = getPrivateMomentumMap();
    map[sessionId] = {
      cash_trend: cashTrend || "unsure",
      new_hires: Number(newHires || 0),
      recorded_at: new Date().toISOString()
    };
    localStorage.setItem(`ff_momentum_${currentUserId}`, JSON.stringify(map));
  } catch (_e) {}
}

function getModuleFiveStepState(session) {
  const eng = getLocalEngagementMap()[session.id] || {};
  const zoomDone = Boolean(session.zoom_joined || eng.zoom_joined || session.checked_in || session.checked_in_live);
  const checkInDone = Boolean(session.checked_in || session.checked_in_live);
  const workbookDone = Boolean(session.workbook_downloaded || eng.workbook_downloaded);
  const surveyDone = Boolean(session.survey_done);
  const swDone = Boolean(session.activity_work_done);

  const steps = [
    { key: "zoom", label: "Zoom", done: zoomDone },
    { key: "checkin", label: "Check-In", done: checkInDone },
    { key: "workbook", label: "Workbook", done: workbookDone },
    { key: "survey", label: "Survey", done: surveyDone },
    { key: "activity", label: "Activity", done: swDone }
  ];
  const completedCount = steps.filter((st) => st.done).length;
  return { steps, completedCount, isFullComplete: completedCount === 5 };
}

function getActivityWorkDueLabel(session) {
  const baseDate = session.next_starts_at
    ? new Date(new Date(session.next_starts_at).getTime() - 24 * 60 * 60 * 1000)
    : new Date(new Date(session.starts_at).getTime() + 6 * 24 * 60 * 60 * 1000);
  const datePart = formatShortDatePT(baseDate);
  const tzAbbr = programTzAbbreviation(baseDate);
  return `Due ${datePart} at 9:00 PM ${tzAbbr}`;
}

function getSessionWindowFor(s) {
  if (s && (s.force_active || s.force_survey_open)) {
    return { state: "open", opensAt: new Date(s.starts_at), closesAt: new Date(Date.now() + 365 * 24 * 3600 * 1000), isLastSession: false };
  }
  if (s.window_opens_at && s.window_closes_at) {
    return getSessionWindowFromServer(s.window_opens_at, s.window_closes_at, new Date());
  }
  const pool = [...(dashboardState?.sessions || []), ...(dashboardState?.all_sessions || [])];
  const trackLabel = s.track_label || "";
  const siblings = pool.filter((x) => (x.track_label || "") === trackLabel);
  const starts = (siblings.length ? siblings : [s]).map((x) => x.starts_at);
  return getSessionWindow(s.starts_at, starts, new Date());
}

function findSessionById(id) {
  const pool = [...(dashboardState?.sessions || []), ...(dashboardState?.all_sessions || [])];
  return pool.find((x) => x.id === id) || null;
}

function showInlineError(el, message) {
  if (!el) return;
  el.textContent = message;
  el.classList.remove("hidden");
}

function clearInlineError(el) {
  if (!el) return;
  el.textContent = "";
  el.classList.add("hidden");
}

function startResendCooldown(btn, seconds = 60) {
  if (!btn) return () => {};
  let remaining = seconds;
  btn.disabled = true;
  btn.textContent = `Resend code (${remaining}s)`;
  const timer = setInterval(() => {
    remaining -= 1;
    if (remaining <= 0) {
      clearInterval(timer);
      btn.disabled = false;
      btn.textContent = "Resend code";
    } else {
      btn.textContent = `Resend code (${remaining}s)`;
    }
  }, 1000);
  return () => clearInterval(timer);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function showToast(message, isError = false) {
  const toast = document.getElementById("toastBanner");
  if (!toast) return;
  toast.textContent = message;
  toast.className = `fixed top-20 left-4 right-4 sm:left-auto sm:right-4 z-50 sm:max-w-sm text-sm px-4 py-3 rounded-xl shadow-lg border transition-all ${
    isError ? "bg-red-900 text-white border-red-700" : "bg-brand-charcoal dark:bg-slate-800 text-white border-slate-700"
  }`;
  toast.classList.remove("hidden");
  setTimeout(() => toast.classList.add("hidden"), 4500);
}

function updateCurriculumProgressStats(sessions) {
  const progLabel = document.getElementById("statProgressLabel");
  const progPct = document.getElementById("statProgressPct");
  if (!progLabel || !progPct) return;

  const list = Array.isArray(sessions) ? sessions : [];
  const total = list.length || 8;
  const completed = list.filter((s) => Boolean(s.survey_done)).length;
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

  progLabel.textContent = `${completed} / ${total}`;
  progPct.textContent = `${pct}%`;
}

// ENTERPRISE BENCHMARK #1: Compact Sub-Bar Module Checklist Pill + Drawer
function renderHeroModuleCompletionTracker(data) {
  const pillHost = document.getElementById("heroModuleTrackerWrap");
  const drawer = document.getElementById("heroModuleDropdown");
  const drawerInner = document.getElementById("heroModuleDropdownInner");
  if (!pillHost || !drawer || !drawerInner) return;

  const sessions = [...(data?.sessions || [])].sort(
    (a, b) => (a.session_number || 0) - (b.session_number || 0)
  );
  if (!sessions.length) {
    pillHost.innerHTML = "";
    drawer.classList.add("hidden");
    return;
  }

  const focusSession =
    sessions.find((s) => s.checkin_open) ||
    sessions.find((s) => {
      const w = getSessionWindowFor(s);
      return w.state === "open" && (!s.survey_done || !s.activity_work_done);
    }) ||
    sessions.find((s) => getSessionWindowFor(s).state === "upcoming") ||
    sessions[sessions.length - 1];

  const { steps, completedCount, isFullComplete } = getModuleFiveStepState(focusSession);
  const win = getSessionWindowFor(focusSession);
  const sessNum = focusSession.session_number || 1;
  const cleanTitle = String(focusSession.title || "").replace(/^Passport Community\s+/i, "");
  const isOpen = drawer.dataset.open === "1";

  pillHost.innerHTML = `
    <button type="button" id="toggleHeaderChecklistBtn" aria-expanded="${isOpen ? "true" : "false"}"
      class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-extrabold transition ${
        isFullComplete
          ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
          : "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300"
      }">
      <span>Session ${sessNum}: ${completedCount}/5</span>
      <span class="text-[9px] opacity-75">${isOpen ? "\u25B2" : "\u25BC"}</span>
    </button>
  `;

  let nextActionHtml = "";
  if (focusSession.checkin_open && !(focusSession.checked_in || focusSession.checked_in_live)) {
    nextActionHtml = `<button type="button" id="heroTrackerActionBtn" data-action="checkin" class="text-[11px] font-extrabold px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition">Check-in Now</button>`;
  } else if (win.state === "open" && !focusSession.survey_done) {
    nextActionHtml = `<button type="button" id="heroTrackerActionBtn" data-action="survey" class="text-[11px] font-extrabold px-3 py-1.5 rounded-lg bg-brand-charcoal dark:bg-amber-600 text-white transition">Take Survey (+100 pts)</button>`;
  } else if (win.state === "open" && !focusSession.activity_work_done) {
    nextActionHtml = `<button type="button" id="heroTrackerActionBtn" data-action="sw" class="text-[11px] font-extrabold px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white transition">Submit Activity (+100 pts)</button>`;
  } else if (focusSession.workbook_pdf_url && win.state === "open" && !steps[2].done) {
    nextActionHtml = `<a id="heroTrackerWorkbookLink" href="${escapeHtml(focusSession.workbook_pdf_url)}" target="_blank" rel="noopener noreferrer" download class="inline-flex items-center text-[11px] font-extrabold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">Download Workbook</a>`;
  } else if (isFullComplete) {
    nextActionHtml = `<span class="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-400">Module Complete \u2713</span>`;
  } else {
    nextActionHtml = `<span class="text-[11px] font-semibold text-slate-500">Opens ${escapeHtml(formatShortDatePT(focusSession.starts_at))}</span>`;
  }

  drawerInner.innerHTML = `
    <div class="space-y-2.5">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="text-xs font-extrabold text-brand-charcoal dark:text-white">${escapeHtml(cleanTitle)}</span>
        <div>${nextActionHtml}</div>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-2">
        ${steps.map((st, idx) => `
          <div class="flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs ${
            st.done
              ? "border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-800/70 dark:bg-emerald-950/40 dark:text-emerald-300 font-bold"
              : "border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/50 text-slate-500 dark:text-slate-400 font-semibold"
          }">
            <span class="w-4 h-4 rounded-full text-[10px] font-extrabold flex items-center justify-center shrink-0 ${
              st.done ? "bg-emerald-600 text-white" : "bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300"
            }">${st.done ? "\u2713" : idx + 1}</span>
            <span class="truncate">${escapeHtml(st.label)}</span>
          </div>
        `).join("")}
      </div>
    </div>
  `;

  document.getElementById("toggleHeaderChecklistBtn")?.addEventListener("click", () => {
    const nextOpen = drawer.classList.contains("hidden");
    drawer.classList.toggle("hidden", !nextOpen);
    drawer.dataset.open = nextOpen ? "1" : "0";
    renderHeroModuleCompletionTracker(dashboardState);
  });

  document.getElementById("heroTrackerActionBtn")?.addEventListener("click", (e) => {
    const act = e.currentTarget.getAttribute("data-action");
    if (act === "checkin") handleLiveCheckIn(focusSession.id);
    else if (act === "survey") openSurveyModal(focusSession);
    else if (act === "sw") openActivityWorkModal(focusSession);
  });

  document.getElementById("heroTrackerWorkbookLink")?.addEventListener("click", () => {
    recordLocalEngagement(focusSession.id, "workbook_downloaded");
    renderHeroModuleCompletionTracker(dashboardState);
    renderSessions(dashboardState?.sessions || []);
  });
}
// ENTERPRISE BENCHMARK #3: Private Weekly Cash and Hiring Log (Profile Accordion)
document.addEventListener("DOMContentLoaded", async () => {
  setupModalsAndInputs();
  setupKnowledgeChatWidget();

  document.getElementById("openPastCohortsBtn")?.addEventListener("click", () => {
    const state = (typeof dashboardState !== "undefined" && dashboardState) || window.__latestDashboardData || {};
    const enrolled = Array.from(new Set([
      state?.active_track,
      ...(state?.assigned_tracks || []),
      "Masterclass 5",
      "Masterclass 4"
    ].filter((t) => t && t !== "ALL"))).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    if (typeof openPastCohortsModal === "function") {
      openPastCohortsModal(state, enrolled);
    }
  });

  wireModalDismiss(document.getElementById("surveyModal"));
  wireModalDismiss(document.getElementById("activityWorkModal"));
  wireModalDismiss(document.getElementById("programRulesModal"));
  wireModalDismiss(document.getElementById("surveyMethodologyModal"));

  document.getElementById("logoutBtn")?.addEventListener("click", async () => {
    try {
      sessionStorage.removeItem(ACTIVE_VIEW_STORAGE_KEY);
    } catch (_e) {}
    const sb = await ensureSupabase();
    await sb.auth.signOut();
      const _p = document.getElementById('signInPin'); if (_p) _p.value = '';
      const _e = document.getElementById('signInEmail'); if (_e) _e.value = '';
    window.location.reload();
  });

  document.getElementById("smsPrefsForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const optedIn = document.getElementById("prefSmsOptIn").checked;
    const phone = document.getElementById("prefPhone").value.replace(/\D/g, "");
    const carrier = document.getElementById("prefCarrier")?.value || "direct";
    const smsErr = document.getElementById("smsPrefsError");

    if (optedIn && phone.length < 10) {
      showInlineError(smsErr, "Please enter your own 10-digit mobile number.");
      return;
    }
    clearInlineError(smsErr);

    const sb = await ensureSupabase();
    const { error } = await sb.rpc("update_sms_preferences", {
      p_sms_opt_in: optedIn,
      p_phone_number: phone,
      p_carrier: carrier
    });
    if (error) {
      showInlineError(smsErr, error.message);
    } else {
      syncSmsStatusBadge();
      showToast("SMS preferences saved!");
    }
  });

  const sb = await ensureSupabase();
  sb.auth.onAuthStateChange(async (_event, session) => {
    if (session?.user) {
      const sameUser = currentUserId === session.user.id;
    currentUserId = session.user.id;
    if (sameUser && (_event === "TOKEN_REFRESHED" || _event === "SIGNED_IN" || _event === "INITIAL_SESSION")) return;
    await loadAuthenticatedDashboard();
    }
  });
});

async function handleLiveCheckIn(sessionId, silent = false) {
  const sb = await ensureSupabase();
  const { error } = await sb.rpc("live_workshop_checkin", {
    p_session_id: sessionId,
    p_timezone: getUserTimezone()
  });
  if (error) {
    if (!silent) showToast(error.message, true);
  } else {
    if (!silent) showToast("Checked in! Your live attendance badge is now active on the leaderboard.");
    await loadAuthenticatedDashboard();
  }
}

function buildProfileAccordionItem({ key, title, subtitle, badgeText, badgeClass, bodyEl }) {
  const acc = document.createElement("div");
  acc.dataset.accordionKey = key;
  acc.className = "profile-accordion-item bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs transition";

  const headerBtn = document.createElement("button");
  headerBtn.type = "button";
  headerBtn.setAttribute("aria-expanded", "false");
  headerBtn.className = "profile-accordion-header w-full px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition";
  headerBtn.innerHTML = `
    <div class="min-w-0 space-y-0.5">
      <div class="text-sm sm:text-base font-extrabold text-brand-charcoal dark:text-white">${escapeHtml(title)}</div>
      <div class="text-xs text-slate-600 dark:text-slate-400">${escapeHtml(subtitle)}</div>
    </div>
    <div class="flex items-center gap-2.5 shrink-0">
      <span class="profile-pill text-[11px] font-extrabold px-2.5 py-0.5 rounded-full shrink-0 ${badgeClass}">${escapeHtml(badgeText)}</span>
      <span class="profile-chev text-xs font-extrabold text-slate-500 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">Open \u25BC</span>
    </div>
  `;

  bodyEl.classList.add("hidden");
  bodyEl.classList.add("p-5", "pt-4", "border-t", "border-slate-100", "dark:border-slate-800");

  const chev = headerBtn.querySelector(".profile-chev");
  headerBtn.addEventListener("click", () => {
    const willOpen = bodyEl.classList.contains("hidden");
    bodyEl.classList.toggle("hidden", !willOpen);
    headerBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
    if (chev) chev.textContent = willOpen ? "Hide \u25B2" : "Open \u25BC";
  });

  acc.appendChild(headerBtn);
  acc.appendChild(bodyEl);
  return acc;
}

function renderRaceResultProfileSection(panel, data, accordionsWrap) {
  let shell = panel.querySelector(":scope > .rr-profile-shell");
  if (shell) shell.remove();

  // Resolve current member row using the real get_member_dashboard fields
  const lb = Array.isArray(data?.leaderboard) ? data.leaderboard : (Array.isArray(data?.standings) ? data.standings : []);
  const meRow = lb.find((r) => r.is_me || r.is_current_user) ||
    lb.find((r) => data?.alias && String(r.alias || r.company_name || "").replace(/^@+/, "").trim().toLowerCase() === String(data.alias).replace(/^@+/, "").trim().toLowerCase()) ||
    data?.me || data?.profile || data?.member || {};

  const sessions = Array.isArray(data?.sessions) ? data.sessions : [];
  const companyName = String(data?.alias || meRow.company_name || meRow.business_name || "Founder").replace(/^@+/, "").trim();
  const displayName = String(meRow.full_name || meRow.name || companyName || "Founder").trim();
  const avatarUrl = meRow.avatar_url || data?.avatar_url || "";
  const _hdrPtsMatch = (document.body.innerText || "").match(/Points:\s*(\d+)/i);
  const _hdrPts = _hdrPtsMatch ? Number(_hdrPtsMatch[1]) : 0;
  const totalPoints = Number(meRow.score ?? meRow.total_points ?? meRow.points ?? data?.total_points ?? data?.points ?? data?.stats?.total_points ?? _hdrPts ?? 0);
  const cohortLabel = String(data?.cohort?.name || data?.cohort_name || "Masterclass 5").trim();
  const cohorts = Array.isArray(data?.cohorts) ? data.cohorts : (Array.isArray(data?.enrolled_cohorts) ? data.enrolled_cohorts : []);
  const cohortCount = Math.max(1, cohorts.length);

  const now = new Date();
  const isCompleted = (s) => Boolean(s.completed || s.status === "completed" || s.attendance_logged || s.checked_in);
  const isLive = (s) => {
    if (!s.starts_at) return false;
    const start = new Date(s.starts_at).getTime();
    const end = s.ends_at ? new Date(s.ends_at).getTime() : start + 90 * 60 * 1000;
    return now.getTime() >= start - 15 * 60 * 1000 && now.getTime() <= end + 15 * 60 * 1000;
  };
  const getStatus = (s) => {
    if (isLive(s)) return "Live";
    if (isCompleted(s)) return "Done";
    if (s.starts_at && new Date(s.starts_at) < now) return "Past";
    return "Upcoming";
  };

  const _hdrSessMatch = (document.body.innerText || "").match(/Sessions:\s*(\d+)\s*\/\s*(\d+)/i);
  const completedCount = Math.max(sessions.filter(isCompleted).length, _hdrSessMatch ? Number(_hdrSessMatch[1]) : 0);
  const totalSessionCount = sessions.length || 8;
  const sortedSessions = [...sessions].sort((a, b) => new Date(a.starts_at || 0) - new Date(b.starts_at || 0));

  const esc = (v) => String(v ?? "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
  const shortDate = (iso) => {
    if (!iso) return "Date TBA";
    return new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" });
  };
  const shortTime = (iso) => {
    if (!iso) return "";
    return new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });
  };
  const shortTopic = (s, idx) => {
    const raw = String(s.title || s.name || `Session ${idx + 1}`).trim();
    return raw.replace(/^Passport Community Masterclass\s*\d*\s*:\s*/i, "").trim() || raw;
  };

  const avatarHtml = typeof renderAvatarCircle === "function"
    ? renderAvatarCircle(avatarUrl, companyName, "w-16 h-16 text-lg ring-4 ring-white dark:ring-slate-900 shrink-0")
    : `<div class="w-16 h-16 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-lg font-extrabold text-slate-700 dark:text-slate-200 shrink-0">${esc((companyName || "F")[0].toUpperCase())}</div>`;

  // Pick default selected session: Live -> Next Upcoming -> Most Recent Past
  let defaultIdx = sortedSessions.findIndex((s) => isLive(s));
  if (defaultIdx < 0) defaultIdx = sortedSessions.findIndex((s) => s.starts_at && new Date(s.starts_at) >= now);
  if (defaultIdx < 0 && sortedSessions.length) defaultIdx = sortedSessions.length - 1;

  shell = document.createElement("div");
  shell.className = "rr-profile-shell space-y-4 mb-5";
  shell.innerHTML = `
    <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
      <div class="h-16 bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900"></div>
      <div class="px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="flex items-center gap-4 min-w-0">
          ${avatarHtml}
          <div class="min-w-0">
            <h2 class="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white truncate">${esc(displayName)}</h2>
            <p class="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5 truncate">${esc(companyName)} · ${esc(cohortLabel)}</p>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <span class="text-xs font-extrabold px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-900/30 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800">${totalPoints} pts</span>
        </div>
      </div>
      <div class="px-5 border-t border-slate-100 dark:border-slate-800 flex gap-6 text-sm font-bold">
        <button type="button" data-rr-tab="calendar" class="rr-tab-btn py-3 border-b-2 border-red-600 text-red-600 dark:text-red-400">Calendar</button>
        <button type="button" data-rr-tab="badges" class="rr-tab-btn py-3 border-b-2 border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200">Badges</button>
        <button type="button" data-rr-tab="settings" class="rr-tab-btn py-3 border-b-2 border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200">Settings</button>
      </div>
    </div>

    <div class="rr-tab-panel rr-calendar-panel space-y-4">
      <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-sm">
        <div class="grid grid-cols-3 divide-x divide-slate-100 dark:divide-slate-800">
          <div class="p-4 sm:p-5">
            <div class="text-2xl sm:text-3xl font-extrabold text-red-600 dark:text-red-400">${completedCount} / ${totalSessionCount}</div>
            <div class="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">Sessions</div>
          </div>
          <div class="p-4 sm:p-5">
            <div class="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">${cohortCount}</div>
            <div class="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">${cohortCount === 1 ? "Cohort" : "Cohorts"}</div>
          </div>
          <div class="p-4 sm:p-5">
            <div class="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white">${totalPoints}</div>
            <div class="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">Points</div>
          </div>
        </div>
      </div>

      <div class="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div class="lg:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 class="text-sm font-extrabold text-slate-900 dark:text-white">Masterclass Calendar</h3>
<div id="interactiveProfileCalendarMount" class="mt-2"></div>
            <div class="flex items-center gap-1 text-[11px] font-bold">
              <button type="button" data-cal-filter="all" class="cal-filter-btn px-2.5 py-1 rounded-lg bg-slate-900 text-white dark:bg-white dark:text-slate-900">All</button>
              <button type="button" data-cal-filter="past" class="cal-filter-btn px-2.5 py-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">Past</button>
              <button type="button" data-cal-filter="upcoming" class="cal-filter-btn px-2.5 py-1 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">Upcoming</button>
            </div>
          </div>
          <div id="rrCalendarGrid" class="space-y-2"></div>
        </div>

        <div class="lg:col-span-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm">
          <div class="text-[11px] font-bold uppercase tracking-wide text-slate-400 mb-3">Selected Session</div>
          <div id="rrSessionDetail" class="space-y-3">
            <p class="text-xs text-slate-500">Select a session to see details.</p>
          </div>
        </div>
      </div>
    </div>
  `;

  const badgesTabPanel = document.createElement("div");
  badgesTabPanel.className = "rr-tab-panel rr-badges-panel hidden";
  const liveBadgesGridWrap = document.getElementById("badgesGridWrap");
  const liveBadgesGrid = document.getElementById("badgesGrid");
  const liveBadgesCount = document.getElementById("badgesEarnedCount");
  badgesTabPanel.innerHTML = `
    <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 shadow-sm space-y-4">
      <div class="flex items-center justify-between gap-3">
        <div>
          <h3 class="text-sm font-extrabold text-slate-900 dark:text-white">Badges</h3>
          <p class="text-xs text-slate-500 dark:text-slate-400">Collect stamps across your Masterclass.</p>
        </div>
        <span id="rrBadgesCount" class="text-[11px] font-extrabold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">${esc(liveBadgesCount ? liveBadgesCount.textContent : "0 / 8 Stamped")}</span>
      </div>
      <div id="rrBadgesMount" class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"></div>
    </div>
  `;
  shell.appendChild(badgesTabPanel);
  const rrBadgesMount = badgesTabPanel.querySelector("#rrBadgesMount");
  if (liveBadgesGrid && rrBadgesMount) {
    rrBadgesMount.innerHTML = liveBadgesGrid.innerHTML;
  } else if (liveBadgesGridWrap && rrBadgesMount) {
    rrBadgesMount.innerHTML = liveBadgesGridWrap.innerHTML;
  }

  panel.insertBefore(shell, accordionsWrap);

  const calGrid = shell.querySelector("#rrCalendarGrid");
  const detailBox = shell.querySelector("#rrSessionDetail");
  let activeFilter = "all";
  let selectedIdx = defaultIdx >= 0 ? defaultIdx : 0;

  const badgeCls = (status) => {
    if (status === "Live") return "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300";
    if (status === "Done") return "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300";
    if (status === "Past") return "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400";
    return "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300";
  };

  const renderDetail = (idx) => {
    const s = sortedSessions[idx];
    if (!s || !detailBox) {
      if (detailBox) detailBox.innerHTML = `<p class="text-xs text-slate-500">No session selected.</p>`;
      return;
    }
    const status = getStatus(s);
    const topic = shortTopic(s, idx);
    const zoomUrl = s.zoom_url || s.zoom_link || s.meeting_url || "";
    const canJoin = Boolean(zoomUrl) && isLive(s);

    detailBox.innerHTML = `
      <div class="flex items-center justify-between gap-2">
        <span class="text-[11px] font-bold px-2 py-0.5 rounded-full ${badgeCls(status)}">${esc(status)}</span>
        <span class="text-xs font-semibold text-slate-500">${esc(shortDate(s.starts_at))}</span>
      </div>
      <h4 class="text-base font-extrabold text-slate-900 dark:text-white leading-snug">${esc(topic)}</h4>
      <div class="space-y-1.5 text-xs text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-100 dark:border-slate-800">
        <div><span class="font-bold text-slate-900 dark:text-white">Time:</span> ${esc(shortTime(s.starts_at) || "TBA")}</div>
        <div><span class="font-bold text-slate-900 dark:text-white">Login:</span> ${canJoin ? "Open now in Zoom" : "Opens 15 minutes before start"}</div>
      </div>
      <div class="pt-2">
        ${canJoin
          ? `<a href="${esc(zoomUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center justify-center w-full px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold transition">Join Zoom</a>`
          : `<span class="inline-flex items-center justify-center w-full px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-bold">${status === "Past" || status === "Done" ? "Session closed" : "Zoom pending"}</span>`
        }
      </div>
    `;
  };

  const renderCalendarRows = () => {
    if (!calGrid) return;
    const filtered = sortedSessions.map((s, idx) => ({ s, idx, status: getStatus(s) })).filter(({ status }) => {
      if (activeFilter === "past") return status === "Past" || status === "Done";
      if (activeFilter === "upcoming") return status === "Upcoming" || status === "Live";
      return true;
    });

    if (!filtered.length) {
      calGrid.innerHTML = `<p class="text-xs text-slate-500 py-3">No sessions in this view.</p>`;
      return;
    }

    calGrid.innerHTML = filtered.map(({ s, idx, status }) => {
      const active = idx === selectedIdx;
      const ringCls = active
        ? "border-slate-900 dark:border-white bg-slate-50 dark:bg-slate-800/80"
        : "border-slate-100 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700";
      return `
        <button type="button" data-cal-idx="${idx}" class="rr-cal-row w-full text-left px-3.5 py-2.5 rounded-xl border ${ringCls} transition flex items-center justify-between gap-3">
          <div class="min-w-0">
            <div class="text-xs font-bold text-slate-900 dark:text-white truncate">${esc(shortTopic(s, idx))}</div>
            <div class="text-[11px] text-slate-500 mt-0.5">${esc(shortDate(s.starts_at))}</div>
          </div>
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${badgeCls(status)}">${esc(status)}</span>
        </button>
      `;
    }).join("");

    calGrid.querySelectorAll(".rr-cal-row").forEach((btn) => {
      const idx = Number(btn.dataset.calIdx);
      btn.addEventListener("click", () => {
        selectedIdx = idx;
        renderCalendarRows();
        renderDetail(idx);
      });
      btn.addEventListener("mouseenter", () => renderDetail(idx));
    });
  };

  shell.querySelectorAll(".cal-filter-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      activeFilter = btn.dataset.calFilter;
      shell.querySelectorAll(".cal-filter-btn").forEach((b) => {
        const on = b === btn;
        b.classList.toggle("bg-slate-900", on);
        b.classList.toggle("text-white", on);
        b.classList.toggle("dark:bg-white", on);
        b.classList.toggle("dark:text-slate-900", on);
        b.classList.toggle("text-slate-500", !on);
      });
      renderCalendarRows();
    });
  });

  renderCalendarRows();
  renderDetail(selectedIdx);

  // Wire sub-tabs (Calendar default, Settings keeps all 5 existing collapsed accordions)
  const calPanel = shell.querySelector(".rr-calendar-panel");
  const bdgPanel = shell.querySelector(".rr-badges-panel");
  const tabBtns = shell.querySelectorAll(".rr-tab-btn");
  const setTab = (mode) => {
    const isCal = mode === "calendar";
    const isBadges = mode === "badges";
    const isSettings = mode === "settings";
    calPanel.classList.toggle("hidden", !isCal);
    if (bdgPanel) bdgPanel.classList.toggle("hidden", !isBadges);
    accordionsWrap.classList.toggle("hidden", !isSettings);
    if (isBadges) {
      const srcGrid = document.getElementById("badgesGrid");
      const dstGrid = shell.querySelector("#rrBadgesMount");
      if (srcGrid && dstGrid) dstGrid.innerHTML = srcGrid.innerHTML;
    }
    tabBtns.forEach((b) => {
      const active = b.dataset.rrTab === mode;
      b.classList.toggle("border-red-600", active);
      b.classList.toggle("text-red-600", active);
      b.classList.toggle("dark:text-red-400", active);
      b.classList.toggle("border-transparent", !active);
      b.classList.toggle("text-slate-500", !active);
    });
  };
  tabBtns.forEach((b) => b.addEventListener("click", () => setTab(b.dataset.rrTab)));
  setTab("calendar");
}
function renderAllProfileAccordions(data) {
  const panel = document.getElementById("settingsPanel");
  if (!panel) return;

  // Capture existing SMS form once before rebuilding clean container
  const existingSmsForm = document.getElementById("smsPrefsForm");
  if (!existingSmsForm) return;

  let wrap = panel.querySelector(":scope > .profile-accordions-wrap");
  if (!wrap) {
    wrap = document.createElement("div");
    wrap.className = "profile-accordions-wrap space-y-3";
    // Move existingSmsForm out safely before clearing static wrapper
    const staticSmsCard = existingSmsForm.closest("div");
    panel.innerHTML = "";
    panel.appendChild(wrap);
    if (staticSmsCard) staticSmsCard.remove();
  } else {
    wrap.innerHTML = "";
  }

  renderRaceResultProfileSection(panel, data, wrap);

  // 1. Program Messages (Collapsed)
  const messages = data?.messages || [];
  const msgBody = document.createElement("div");
  msgBody.className = "space-y-3";
  if (!messages.length) {
    msgBody.innerHTML = `<p class="text-xs text-slate-600 dark:text-slate-400">No messages from coordinators yet.</p>`;
  } else {
    msgBody.innerHTML = `
      <div class="divide-y divide-slate-100 dark:divide-slate-800">
        ${messages.map((m) => `
          <div class="py-3 space-y-1 ${m.is_read ? "" : "bg-amber-50/60 dark:bg-amber-950/20 px-3 rounded-xl"}">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-extrabold">${escapeHtml(m.subject)}</span>
              <div class="flex items-center gap-2.5 shrink-0">
                <span class="text-[11px] text-slate-400">${new Date(m.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })} \u2022 ${escapeHtml(m.sender_alias)}</span>
                <button type="button" data-delete-msg-id="${escapeHtml(m.id)}" class="delete-direct-msg-btn text-[11px] font-bold text-red-600 hover:underline">Delete</button>
              </div>
            </div>
            <p class="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line break-words">${escapeHtml(m.body)}</p>
          </div>
        `).join("")}
      </div>
    `;
    msgBody.querySelectorAll(".delete-direct-msg-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const msgId = btn.dataset.deleteMsgId;
        if (!msgId) return;
        btn.disabled = true;
        btn.textContent = "Deleting...";
        const sb = await ensureSupabase();
        const { data: { user: curUser } } = await sb.auth.getUser();
        const { error } = await sb.rpc("delete_my_direct_message", {
          p_message_id: msgId,
          p_user_id: curUser?.id || null
        });
        if (error) {
          showToast(error.message || "Could not delete message.", true);
          btn.disabled = false;
          btn.textContent = "Delete";
          return;
        }
        showToast("Message deleted.");
        await loadAuthenticatedDashboard();
      });
    });
  }
  const unreadCount = messages.filter((m) => !m.is_read).length;
  const msgAccordion = buildProfileAccordionItem({
    key: "messages",
    title: "Program Messages",
    subtitle: "Read notes from program coordinators.",
    badgeText: unreadCount ? `${unreadCount} New` : (messages.length ? "Read" : "None"),
    badgeClass: unreadCount
      ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
      : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400",
    bodyEl: msgBody
  });
  wrap.appendChild(msgAccordion);

  // Subtle top-bar pill on the Profile nav button when unread messages exist
  const syncTopNavMsgPill = (count) => {
    const profileBtn = Array.from(document.querySelectorAll("header button, nav button, header a, nav a"))
      .find((el) => el.textContent.trim().replace(/\d+$/, "").trim() === "Profile");
    if (!profileBtn) return;
    let pill = profileBtn.querySelector(".top-nav-msg-pill");
    if (count > 0) {
      if (!pill) {
        pill = document.createElement("span");
        pill.title = "View unread Program Messages";
        pill.className = "top-nav-msg-pill ml-1.5 inline-flex items-center justify-center rounded-full bg-amber-500 hover:bg-amber-600 text-white text-[10px] font-bold px-1.5 min-w-[18px] h-[18px] leading-none cursor-pointer transition";
        pill.addEventListener("click", (e) => {
          e.stopPropagation();
          e.preventDefault();
          profileBtn.click();
          setTimeout(() => {
            const settingsTab = Array.from(document.querySelectorAll("button"))
              .find((b) => b.textContent.trim() === "Settings");
            if (settingsTab) settingsTab.click();
            setTimeout(() => {
              const msgCard = Array.from(document.querySelectorAll("button, div"))
                .find((el) => el.textContent.includes("Program Messages") && el.getAttribute("aria-expanded") !== null);
              if (msgCard) {
                msgCard.scrollIntoView({ behavior: "smooth", block: "center" });
                if (msgCard.getAttribute("aria-expanded") === "false") msgCard.click();
              }
            }, 60);
          }, 40);
        });
        profileBtn.appendChild(pill);
      }
      pill.textContent = String(count);
    } else if (pill) {
      pill.remove();
    }
  };
  syncTopNavMsgPill(unreadCount);

  // Auto-mark messages read when the Program Messages accordion is opened
  if (unreadCount > 0) {
    let marked = false;
    msgAccordion.addEventListener("click", async () => {
      if (marked) return;
      marked = true;
      messages.forEach((m) => { m.is_read = true; });
      msgBody.querySelectorAll(".bg-amber-50\\/60").forEach((row) => {
        row.classList.remove("bg-amber-50/60", "dark:bg-amber-950/20", "px-3", "rounded-xl");
      });
      syncTopNavMsgPill(0);
      const badgeEl = msgAccordion.querySelector("span.rounded-full");
      if (badgeEl) {
        badgeEl.textContent = "Read";
        badgeEl.className = "rounded-full px-2.5 py-0.5 text-[11px] font-bold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400";
      }
      try {
        const sb = await ensureSupabase();
        await sb.rpc("mark_my_messages_read");
      } catch (e) {
        console.warn("mark_my_messages_read failed:", e);
      }
    }, { once: true });
  }

  // 2. Leaderboard Profile (Collapsed)
  const meRow = (data?.standings || []).find((s) => s.is_me) || {};
  const companyName = String(data?.alias || meRow.company_name || "").replace(/^@+/, "").trim();
  const brandBody = document.createElement("div");
  brandBody.className = "space-y-4";
  brandBody.innerHTML = `
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
      <div class="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
        <div class="text-xs font-extrabold">Founder Headshot</div>
        <img id="previewAvatarImg" src="${escapeHtml(meRow.avatar_url || "")}" alt="Headshot preview" class="${meRow.avatar_url ? "" : "hidden "}w-14 h-14 rounded-full object-cover border border-slate-300" />
            <div class="w-full mt-3 text-left">
              <label for="settingsLinkedinInput" class="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">LinkedIn URL (optional)</label>
              <input id="settingsLinkedinInput" type="url" value="${escapeHtml(meRow.linkedin_url || "")}" placeholder="https://www.linkedin.com/in/your-name" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white" />
            </div>
        <input type="file" id="uploadAvatarInput" accept="image/*" class="block w-full text-xs text-slate-600 dark:text-slate-400 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-slate-100 file:text-slate-800 hover:file:bg-slate-200 cursor-pointer" />
      </div>
      <div class="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
        <div class="text-xs font-extrabold">Company Logo</div>
        <img id="previewLogoImg" src="${escapeHtml(meRow.logo_url || "")}" alt="Logo preview" class="${meRow.logo_url ? "" : "hidden "}w-14 h-14 rounded-lg object-contain bg-white border border-slate-300 p-1" />
        <input type="file" id="uploadLogoInput" accept="image/*" class="block w-full text-xs text-slate-600 dark:text-slate-400 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-slate-100 file:text-slate-800 hover:file:bg-slate-200 cursor-pointer" />
      </div>
    </div>
    <div>
      <label class="block text-xs font-bold mb-1">Company Name</label>
      <input type="text" id="brandingCompanyInput" value="${escapeHtml(companyName)}" placeholder="Acme Solutions LLC" class="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
    </div>
    <button type="button" id="saveBrandingBtn" class="px-4 py-2.5 rounded-xl bg-brand-charcoal dark:bg-amber-600 text-white text-xs font-extrabold hover:opacity-95 transition">Save Profile</button>
  `;
  brandBody.querySelector("#saveBrandingBtn")?.addEventListener("click", async () => {
    const btn = brandBody.querySelector("#saveBrandingBtn");
    const sb = await ensureSupabase();
    const { data: { user } } = await sb.auth.getUser();
    const uid = user?.id;
    if (!uid) {
      showToast("Please sign in again.", true);
      return;
    }
    btn.disabled = true;
    btn.textContent = "Saving...";
    try {
      let avatarUrl = null;
      let logoUrl = null;
      const avatarFile = document.getElementById("uploadAvatarInput")?.files?.[0];
      if (avatarFile) {
        const compressed = await compressImageToBlob(avatarFile, 256);
        const path = `headshots/${uid}-${Date.now()}.webp`;
        const { error: upErr } = await sb.storage.from("member-branding").upload(path, compressed, { contentType: "image/webp", upsert: true });
        if (upErr) throw upErr;
        avatarUrl = sb.storage.from("member-branding").getPublicUrl(path).data.publicUrl;
      }
      const logoFile = document.getElementById("uploadLogoInput")?.files?.[0];
      if (logoFile) {
        const compressed = await compressImageToBlob(logoFile, 256);
        const path = `logos/${uid}-${Date.now()}.webp`;
        const { error: upErr } = await sb.storage.from("member-branding").upload(path, compressed, { contentType: "image/webp", upsert: true });
        if (upErr) throw upErr;
        logoUrl = sb.storage.from("member-branding").getPublicUrl(path).data.publicUrl;
      }
      const nextCompany = document.getElementById("brandingCompanyInput")?.value || null;
      const { error: rpcErr } = await sb.rpc("update_member_branding", {
        p_user_id: uid,
        p_avatar_url: avatarUrl,
        p_logo_url: logoUrl,
        p_company_name: nextCompany
      });
      if (rpcErr) throw rpcErr;
      showToast("Profile updated!");
      await loadAuthenticatedDashboard();
    } catch (err) {
      showToast(err.message || "Could not save profile.", true);
    } finally {
      btn.disabled = false;
      btn.textContent = "Save Profile";
    }
  });
  wrap.appendChild(buildProfileAccordionItem({
    key: "branding",
    title: "Leaderboard Profile",
    subtitle: "Edit your company name, headshot, and logo.",
    badgeText: companyName ? "Saved" : "Set Up",
    badgeClass: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
    bodyEl: brandBody
  }));

  // 3. SMS Session Reminders (Collapsed)
  const smsBody = document.createElement("div");
  smsBody.className = "space-y-4 max-w-xl";
  const smsIntro = document.createElement("p");
  smsIntro.className = "text-xs text-slate-600 dark:text-slate-400";
  smsIntro.textContent = "Get text alerts from (504) 408-6299 before sessions.";
  smsBody.appendChild(smsIntro);
  smsBody.appendChild(existingSmsForm);
  const isSmsOn = Boolean(data?.sms_opt_in);
  wrap.appendChild(buildProfileAccordionItem({
    key: "sms",
    title: "SMS Text Reminders",
    subtitle: "Turn text reminders on or off.",
    badgeText: isSmsOn ? "SMS On" : "SMS Off",
    badgeClass: isSmsOn
      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
      : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400",
    bodyEl: smsBody
  }));

  // 4. Sign-In PIN (Collapsed)
  const pinBody = document.createElement("div");
  pinBody.className = "space-y-3";
  pinBody.innerHTML = `
    <p class="text-xs text-slate-600 dark:text-slate-400">Change your 4-digit sign-in PIN.</p>
    <form id="updatePinForm" class="flex flex-wrap items-center gap-2">
      <input id="newMemberPinInput" type="password" inputmode="numeric" pattern="[0-9]{4}" maxlength="4" required autocomplete="new-password" placeholder="New 4-Digit PIN" class="text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tracking-widest" />
      <button type="submit" class="text-xs font-extrabold px-4 py-2 rounded-xl bg-brand-charcoal dark:bg-amber-600 text-white hover:opacity-95">Save PIN</button>
    </form>
  `;
  pinBody.querySelector("#updatePinForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const newPin = document.getElementById("newMemberPinInput").value.trim();
    if (!/^\d{4}$/.test(newPin)) {
      showToast("Enter 4 numbers.", true);
      return;
    }
    const sb = await ensureSupabase();
    const { error } = await sb.auth.updateUser({ password: formatPinForAuth(newPin) });
    if (error) showToast(error.message, true);
    else {
      document.getElementById("newMemberPinInput").value = "";
      showToast("4-Digit PIN updated!");
    }
  });
  wrap.appendChild(buildProfileAccordionItem({
    key: "pin",
    title: "Sign-In PIN",
    subtitle: "Update your 4-digit login PIN.",
    badgeText: "Active",
    badgeClass: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
    bodyEl: pinBody
  }));
}
window.__refreshDashboard = loadAuthenticatedDashboard;
async function loadAuthenticatedDashboard() {
  const sb = await ensureSupabase();
  initLivePollRealtime(sb);
  if (!currentUserId) {
    const { data: { user } } = await sb.auth.getUser();
    currentUserId = user?.id || null;
  }

  if (!window.__signInLoggedThisTab) {
    window.__signInLoggedThisTab = true;
    (async () => { try { await sb.rpc("log_user_sign_in", { p_metadata: { user_agent: navigator.userAgent } }); } catch (_e) {} })();
  }

  const { data, error } = await sb.rpc("get_member_dashboard");
  if (error || !data) {
    showToast(error?.message || "Unable to load dashboard.", true);
    return;
  }

  dashboardState = data;
  document.getElementById("authView")?.classList.add("hidden");
  document.getElementById("dashboardView")?.classList.remove("hidden");

  const standings = withCompetitionRanks(data.standings || []);
  const me = standings.find((s) => s.is_me);
  const myScore = me ? Number(me.score) : 50;
  const myRank = me
    ? `${me.tied_count > 1 ? "Tied for " : ""}${formatRankLabel(me.rank)} of ${standings.length}`
    : "\u2014";
  const cleanAlias = String(data.alias || "").replace(/^@+/, "");

  document.getElementById("navPointsBadge").textContent = `${myScore} pts`;
  document.getElementById("navAliasBadge").textContent = cleanAlias;
  document.getElementById("navUserControls").classList.remove("hidden"); document.getElementById("headerSubBar")?.classList.remove("hidden");
  document.getElementById("heroTrackLabel").textContent = data.active_track;
  ensurePastCohortsButton(data);
  if (document.getElementById("dashWelcomeTitle")) document.getElementById("dashWelcomeTitle").textContent = cleanAlias ? `Welcome, ${cleanAlias}` : "Welcome";
  document.getElementById("statCurrentRank").textContent = myRank;
  document.getElementById("statTotalPoints").textContent = myScore;

  document.getElementById("prefSmsOptIn").checked = Boolean(data.sms_opt_in);
  const storedPhoneDigits = String(data.phone_number || "").replace(/\D/g, "");
  const prefPhoneEl = document.getElementById("prefPhone");
  prefPhoneEl.value = storedPhoneDigits && storedPhoneDigits !== PROGRAM_SMS_DIGITS ? formatUsDigits(data.phone_number) : "";
  if (document.getElementById("prefCarrier")) document.getElementById("prefCarrier").value = data.carrier || "";

  const zoomBtn = document.getElementById("heroZoomBtn");
  const isClosed = Boolean(data.is_track_locked && !data.is_admin);
  zoomBtn.classList.remove("hidden");

  const nextWin = data.next_session ? getSessionWindowFor(data.next_session) : null;
  const zoomLockedByWindow = !data.is_admin && nextWin && nextWin.state !== "open";
  if (isClosed || zoomLockedByWindow || !data.next_session?.zoom_join_url) {
    zoomBtn.removeAttribute("href");
    zoomBtn.setAttribute("aria-disabled", "true");
    zoomBtn.onclick = null;
    zoomBtn.className = "inline-flex items-center gap-1.5 bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-bold text-[11px] px-2.5 py-1 rounded-lg cursor-not-allowed";
    zoomBtn.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-slate-400"></span><span>Zoom Pending</span>`;
    document.getElementById("statNextClass").textContent = data.next_session?.starts_at
      ? formatSessionStartPT(data.next_session.starts_at)
      : `${data.active_track} Concluded`;
  } else {
    zoomBtn.href = data.next_session.zoom_join_url;
    zoomBtn.removeAttribute("aria-disabled");
    zoomBtn.onclick = () => {
      const targetSessId = data.live_session?.id || data.next_session?.id;
      if (targetSessId) {
        recordLocalEngagement(targetSessId, "zoom_joined");
        renderHeroModuleCompletionTracker(dashboardState);
        renderSessions(dashboardState?.sessions || []);
      }
      if (data.live_session && !data.live_session.checked_in) {
        handleLiveCheckIn(data.live_session.id, true);
      }
    };
    zoomBtn.className = "inline-flex items-center gap-1.5 bg-brand-charcoal dark:bg-amber-600 hover:bg-slate-800 text-white font-extrabold text-[11px] px-3 py-1 rounded-lg shadow-xs transition";
    zoomBtn.innerHTML = `<span class="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span><span>Join Zoom</span>`;
    document.getElementById("statNextClass").textContent = formatSessionStartPT(data.next_session.starts_at);
  }

  setupTopNavigationAndAdmin(data);
  renderAllProfileAccordions(data);

  renderHeroModuleCompletionTracker(data);
  renderLiveWorkshopBanner(data.live_session, data.sessions || []);
  renderSessions(data.sessions || []);
  updateCurriculumProgressStats(data.sessions || []);
  if (standings.length > 0) {
    renderLeaderboard(standings, data.active_track, Boolean(data.is_track_locked));
  } else {
    selectLeaderboardTrack(data.active_track || "Masterclass 5");
  }
  renderBadgesShowcase(data);

  let savedView = "home";
  try {
    savedView = sessionStorage.getItem(ACTIVE_VIEW_STORAGE_KEY) || "home";
  } catch (_e) {}
  if (savedView === "admin" && !data.is_admin) savedView = "home";
  renderHomeView(data); /* duplicate 5-step card removed in favor of single unified session bar */
  switchMainView(savedView, data);
}

function getFilteredAdminSessions(data) {
  const all = data?.all_sessions || [];
  if (adminTrackFilter === "ALL") return all;
  return all.filter((s) => s.track_label === adminTrackFilter);
}

const WELCOME_VIDEO_URL = "https://player.vimeo.com/video/1254314376?autopause=0&player_id=0&app_id=58479";


function ensurePastCohortsButton(data) { return; // moved to Profile tab
  const rulesBtn = document.getElementById("openProgramRulesBtn");
  if (!rulesBtn || !rulesBtn.parentElement) return;

  const state = (typeof dashboardState !== "undefined" && dashboardState) || null;
  const enrolled = Array.from(new Set([
    data?.active_track,
    state?.active_track,
    ...(data?.assigned_tracks || []),
    ...(state?.assigned_tracks || [])
  ].filter((t) => t && t !== "ALL"))).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));

  const existingBtn = document.getElementById("openPastCohortsBtn");
  if (enrolled.length <= 1) {
    // Only hide if truly 1 cohort across both data and dashboardState
    // keep static #openPastCohortsBtn visible
    return;
  }

  let btn = existingBtn;
  if (!btn) {
    btn = document.createElement("button");
    btn.type = "button";
    btn.id = "openPastCohortsBtn";
    btn.className = "px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-[11px] font-semibold text-slate-600 dark:text-slate-300 transition";
    rulesBtn.parentElement.insertBefore(btn, rulesBtn);
  }
  btn.textContent = "Past Cohorts";
  btn.onclick = () => openPastCohortsModal(data, enrolled);
}

function openPastCohortsModal(data, enrolled) {
  let modal = document.getElementById("pastCohortsModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "pastCohortsModal";
    modal.className = "fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4";
    document.body.appendChild(modal);
    wireModalDismiss(modal);
  }

  function renderCohortList() {
    modal.innerHTML = `
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h3 class="text-base font-extrabold text-brand-charcoal dark:text-white">Your Masterclasses</h3>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Open materials, recordings, or badges from any cohort you joined.</p>
          </div>
          <button type="button" id="closePastCohortsBtn" class="text-xs font-bold px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700">Close</button>
        </div>
        <div class="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          ${enrolled.map((t) => {
            const isCurrent = t === data?.active_track;
            return `
              <div class="px-4 py-3 flex items-center justify-between gap-3 bg-white dark:bg-slate-900 hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition">
                <div class="min-w-0">
                  <div class="text-xs font-extrabold text-brand-charcoal dark:text-white">${escapeHtml(t)}</div>
                  <div class="text-[11px] text-slate-500 dark:text-slate-400">${isCurrent ? "Currently viewing" : "Materials, videos and badges"}</div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button type="button" data-pc-open="${escapeHtml(t)}" data-pc-view="sessions" class="px-2.5 py-1 rounded-lg text-[11px] font-bold ${isCurrent ? "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300" : "bg-brand-charcoal dark:bg-amber-600 text-white"}">${isCurrent ? "Active" : "Open"}</button>
                  <button type="button" data-pc-open="${escapeHtml(t)}" data-pc-view="badges" class="px-2.5 py-1 rounded-lg text-[11px] font-semibold border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">Badges</button>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      </div>
    `;
    modal.classList.remove("hidden");
    document.getElementById("closePastCohortsBtn")?.addEventListener("click", () => modal.classList.add("hidden"));
    modal.querySelectorAll("[data-pc-open]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const targetTrack = btn.getAttribute("data-pc-open");
        const targetView = btn.getAttribute("data-pc-view") || "sessions";
        renderCohortArchive(targetTrack, targetView);
      });
    });
  }

  function getSessionsForTrack(track) {
    const state = (typeof dashboardState !== "undefined" && dashboardState) || window.__latestDashboardData || data || {};
    const all = state?.all_sessions || state?.admin_sessions || [];
    const matched = all.filter((s) => (s.track || s.cohort || s.masterclass) === track);
    if (matched.length) return matched.sort((a, b) => (a.session_number || 0) - (b.session_number || 0));
    if (track === (state?.active_track || data?.active_track) && Array.isArray(state?.sessions)) {
      return [...state.sessions].sort((a, b) => (a.session_number || 0) - (b.session_number || 0));
    }
    return [];
  }

  function renderCohortArchive(track, view) {
    const sessions = getSessionsForTrack(track);
    const pillCls = "px-2.5 py-1 rounded-full text-[11px] font-bold border transition";
    const activePill = "bg-brand-charcoal dark:bg-amber-600 text-white border-brand-charcoal dark:border-amber-600";
    const idlePill = "bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700";

    const sessionsHtml = sessions.length
      ? sessions.map((s) => {
          const title = escapeHtml(s.title || `${track} — Session ${s.session_number || ""}`);
          const dt = (s.session_date || s.starts_at) ? escapeHtml(s.session_date || s.starts_at) : "";
          const slides = s.slides_pdf_url || s.slides_url || s.deck_url || "";
          const workbook = s.workbook_pdf_url || s.workbook_url || "";
          const video = s.recording_url || s.video_url || "";
          const activity = s.activity_url || s.deliverable_url || "";
          return `
            <div class="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/40 space-y-2">
              <div>
                <div class="text-xs font-extrabold text-brand-charcoal dark:text-white">${title}</div>
                ${dt ? `<div class="text-[11px] text-slate-500 dark:text-slate-400">${dt}</div>` : ""}
              </div>
              <div class="flex flex-wrap gap-1.5">
                ${video ? `<button type="button" data-pc-video="${escapeHtml(video)}" data-pc-title="${title}" class="${pillCls} bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800">Recording</button>` : `<span class="${pillCls} opacity-45 border-slate-200 dark:border-slate-700 text-slate-500">Recording — Soon</span>`}
                ${slides ? `<a href="${escapeHtml(slides)}" target="_blank" rel="noopener" class="${pillCls} ${idlePill}">Slides PDF</a>` : `<span class="${pillCls} opacity-45 border-slate-200 dark:border-slate-700 text-slate-500">Slides — Soon</span>`}
                ${workbook ? `<a href="${escapeHtml(workbook)}" target="_blank" rel="noopener" class="${pillCls} ${idlePill}">Workbook PDF</a>` : `<span class="${pillCls} opacity-45 border-slate-200 dark:border-slate-700 text-slate-500">Workbook — Soon</span>`}
                ${activity ? `<a href="${escapeHtml(activity)}" target="_blank" rel="noopener" class="${pillCls} ${idlePill}">Activity</a>` : `<span class="${pillCls} opacity-45 border-slate-200 dark:border-slate-700 text-slate-500">Activity — Soon</span>`}
              </div>
            </div>`;
        }).join("")
      : `<div class="p-6 text-center text-xs text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-slate-700 rounded-xl">No archived session materials are loaded for ${escapeHtml(track)} yet.</div>`;

    const badgesHtml = `<div class="p-5 text-center text-xs text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-800/40">Stamped in your passports for <strong>${escapeHtml(track)}</strong> will appear here as cohort standings finalize.</div>`;

    modal.innerHTML = `
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[88vh] flex flex-col p-6 shadow-2xl space-y-4">
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <button type="button" id="pcBackBtn" class="text-xs font-bold px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800">&larr; Back</button>
            <div>
              <h3 class="text-base font-extrabold text-brand-charcoal dark:text-white">${escapeHtml(track)}</h3>
              <p class="text-[11px] text-slate-500 dark:text-slate-400">Read-only archive • Active cohort stays unchanged</p>
            </div>
          </div>
          <button type="button" id="closePastCohortsBtn" class="text-xs font-bold px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700">Close</button>
        </div>

        <div class="flex items-center gap-1.5">
          <button type="button" data-pc-tab="sessions" class="${pillCls} ${view === "sessions" ? activePill : idlePill}">Sessions and Materials</button>
          <button type="button" data-pc-tab="badges" class="${pillCls} ${view === "badges" ? activePill : idlePill}">Badges</button>
        </div>

        <div class="overflow-y-auto space-y-2.5 pr-1 flex-1 min-h-0">
          ${view === "badges" ? badgesHtml : sessionsHtml}
        </div>
      </div>
    `;

    document.getElementById("pcBackBtn")?.addEventListener("click", renderCohortList);
    document.getElementById("closePastCohortsBtn")?.addEventListener("click", () => modal.classList.add("hidden"));
    modal.querySelectorAll("[data-pc-tab]").forEach((btn) => {
      btn.addEventListener("click", () => renderCohortArchive(track, btn.getAttribute("data-pc-tab")));
    });
    modal.querySelectorAll("[data-pc-video]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const url = btn.getAttribute("data-pc-video");
        const title = btn.getAttribute("data-pc-title") || "Session Recording";
        if (typeof openRecordingModal === "function") {
          openRecordingModal({ recording_url: url, title });
        } else {
          window.open(url, "_blank", "noopener");
        }
      });
    });
  }

  renderCohortList();
}

function injectHomeFiveSteps() {
  const host = document.getElementById("homeContainer");
  if (!host || document.getElementById("homeFiveStepsCard")) return;
  const card = document.createElement("div");
  card.id = "homeFiveStepsCard";
  card.className = "rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-sm";
  card.innerHTML = `
    <div class="flex items-center justify-between gap-2 mb-3">
      <h2 class="text-sm font-extrabold text-slate-900 dark:text-white">Your 5 Session Steps</h2>
      <span class="text-[11px] font-semibold text-slate-500">One step at a time</span>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
      <div class="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
        <div class="text-[10px] font-extrabold text-red-600 dark:text-red-400">STEP 1</div>
        <div class="text-xs font-extrabold text-slate-900 dark:text-white mt-0.5">Get Materials</div>
        <div class="text-[11px] text-slate-500 mt-0.5">Always open once posted</div>
      </div>
      <div class="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
        <div class="text-[10px] font-extrabold text-slate-500">STEP 2</div>
        <div class="text-xs font-extrabold text-slate-900 dark:text-white mt-0.5">Check-in</div>
        <div class="text-[11px] text-slate-500 mt-0.5">15 min pre to 15 min post</div>
      </div>
      <div class="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
        <div class="text-[10px] font-extrabold text-slate-500">STEP 3</div>
        <div class="text-xs font-extrabold text-slate-900 dark:text-white mt-0.5">Activity Work</div>
        <div class="text-[11px] text-slate-500 mt-0.5">Open until Session 8</div>
      </div>
      <div class="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
        <div class="text-[10px] font-extrabold text-slate-500">STEP 4</div>
        <div class="text-xs font-extrabold text-slate-900 dark:text-white mt-0.5">Take Survey</div>
        <div class="text-[11px] text-slate-500 mt-0.5">Open until Session 8</div>
      </div>
      <div class="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-3">
        <div class="text-[10px] font-extrabold text-slate-500">STEP 5</div>
        <div class="text-xs font-extrabold text-slate-900 dark:text-white mt-0.5">Watch Replay</div>
        <div class="text-[11px] text-slate-500 mt-0.5">Always open once posted</div>
      </div>
    </div>
  `;
  host.prepend(card);
}
function renderHomeView(data) {
  const host = document.getElementById("homeContainer");
  if (!host) return;

  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const sessions = Array.isArray(data?.sessions) ? [...data.sessions].sort((a, b) => new Date(a.starts_at || 0) - new Date(b.starts_at || 0)) : [];
  const lb = withCompetitionRanks(Array.isArray(data?.leaderboard) ? data.leaderboard : (Array.isArray(data?.standings) ? data.standings : []));
  const cohortLabel = String(data?.cohort?.name || data?.cohort_name || "Masterclass 5").trim();

  const now = new Date();
  const focus =
    sessions.find((s) => {
      if (!s.starts_at) return false;
      const st = new Date(s.starts_at).getTime();
      const en = s.ends_at ? new Date(s.ends_at).getTime() : st + 90 * 60 * 1000;
      return now.getTime() >= st - 15 * 60 * 1000 && now.getTime() <= en + 15 * 60 * 1000;
    }) ||
    sessions.find((s) => s.starts_at && new Date(s.starts_at) >= now) ||
    sessions[0] ||
    null;

  const focusTopic = focus
    ? String(focus.title || focus.name || "Next Session").replace(/^Passport Community Masterclass\s*\d*\s*:\s*/i, "").trim()
    : "No sessions scheduled";
  const focusDate = focus?.starts_at
    ? new Date(focus.starts_at).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric", year: "numeric" })
    : "Date TBA";
  const focusTime = focus?.starts_at
    ? new Date(focus.starts_at).toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" })
    : "";
  const isLiveNow = (() => {
    if (!focus?.starts_at) return false;
    const st = new Date(focus.starts_at).getTime();
    const en = focus.ends_at ? new Date(focus.ends_at).getTime() : st + 90 * 60 * 1000;
    return now.getTime() >= st - 15 * 60 * 1000 && now.getTime() <= en + 15 * 60 * 1000;
  })();

  const statusLabel = isLiveNow ? "Live Now" : (focus?.starts_at && new Date(focus.starts_at) < now ? "Past" : "Upcoming");
  const statusCls = isLiveNow
    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
    : "bg-red-50 text-red-700 dark:bg-red-900/30 dark:text-red-300";

  const memberCardsHtml = lb.length
    ? lb.map((row) => {
        const cleanName = String(row.full_name || row.company_name || row.alias || "Founder").replace(/^@+/, "").trim();
        const cleanCompany = String(row.company_name || row.alias || "").replace(/^@+/, "").trim();
        const pts = Number(row.score ?? row.total_points ?? row.points ?? 0);
        const avatar = typeof renderAvatarCircle === "function"
          ? renderAvatarCircle(row.avatar_url || "", cleanName, "w-14 h-14 text-base mx-auto")
          : `<div class="w-14 h-14 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-base font-extrabold text-slate-700 dark:text-slate-200 mx-auto">${esc((cleanName || "F")[0].toUpperCase())}</div>`;
        return `
          <button type="button" data-member-idx="${lb.indexOf(row)}" class="cohort-member-card w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 text-center shadow-sm hover:border-slate-400 dark:hover:border-slate-600 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-amber-500/50 transition cursor-pointer">
            ${avatar}
            <div class="text-sm font-extrabold text-slate-900 dark:text-white mt-3 truncate">${esc(cleanName)}</div>
            ${cleanCompany && cleanCompany.toLowerCase() !== cleanName.toLowerCase()
              ? `<div class="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5 truncate">${esc(cleanCompany)}</div>`
              : `<div class="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">${esc(cohortLabel)}</div>`
            }
            <div class="mt-2.5 inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">${pts} pts</div>
          </button>
        `;
      }).join("")
    : `<p class="text-xs text-slate-500 col-span-full py-4">No cohort members yet.</p>`;

  host.innerHTML = `
    <div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 shadow-sm">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="space-y-1.5 min-w-0">
          <div class="flex items-center gap-2 text-[11px] font-bold">
            <span class="px-2 py-0.5 rounded-full ${statusCls}">${esc(statusLabel)}</span>
            <span class="text-slate-500 dark:text-slate-400">${esc(focusDate)}${focusTime ? ` · ${esc(focusTime)}` : ""}</span>
          </div>
          <h2 class="text-lg sm:text-xl font-extrabold tracking-tight text-slate-900 dark:text-white truncate">${esc(focusTopic)}</h2>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <button type="button" id="homeGoSessionsBtn" class="px-4 py-2.5 rounded-xl bg-brand-charcoal dark:bg-amber-600 hover:opacity-95 text-white text-xs font-extrabold transition">Open Masterclass</button>
          <button type="button" id="homeGoLeaderboardBtn" class="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold transition">Open Leaderboard</button>
        </div>
      </div>
    </div>

    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2 px-1">
        <h3 class="text-sm font-extrabold text-slate-900 dark:text-white">Members</h3>
        <span class="text-[11px] font-semibold text-slate-500">${lb.length} ${lb.length === 1 ? "Member" : "Members"}</span>
      </div>
      <div class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
        ${memberCardsHtml}
      </div>
    </div>
  `;

  host.querySelector("#homeGoSessionsBtn")?.addEventListener("click", () => {
    document.querySelector('[data-nav="sessions"]')?.click();
  });
  host.querySelector("#homeGoLeaderboardBtn")?.addEventListener("click", () => {
    document.querySelector('[data-nav="leaderboard"]')?.click();
  });

  const openMemberModal = (row, rankIdx) => {
    document.getElementById("cohortMemberModal")?.remove();
    const cleanName = String(row.full_name || row.company_name || row.alias || "Founder").replace(/^@+/, "").trim();
    const cleanCompany = String(row.company_name || row.alias || "").replace(/^@+/, "").trim();
    const pts = Number(row.score ?? row.total_points ?? row.points ?? 0);
    const rankNum = Number(row.rank ?? rankIdx + 1);
    const sessDone = row.sessions_completed ?? row.completed_sessions ?? row.attendance_count ?? null;
    const totalSess = sessions.length || 8;
    const bio = String(row.bio || row.about || "").trim();
    const avatar = typeof renderAvatarCircle === "function"
      ? renderAvatarCircle(row.avatar_url || "", cleanName, "w-20 h-20 text-2xl mx-auto")
      : `<div class="w-20 h-20 rounded-full bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-2xl font-extrabold text-slate-700 dark:text-slate-200 mx-auto">${esc((cleanName || "F")[0].toUpperCase())}</div>`;

    const modal = document.createElement("div");
    modal.id = "cohortMemberModal";
    modal.className = "fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4";
    modal.setAttribute("role", "dialog");
    modal.setAttribute("aria-modal", "true");
    modal.innerHTML = `
      <div class="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl relative text-center">
        <button type="button" id="closeMemberModalBtn" aria-label="Close" class="absolute top-3 right-3 w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center font-bold">&times;</button>
        ${avatar}
        <h3 class="text-lg font-extrabold text-slate-900 dark:text-white mt-3">${esc(cleanName)}</h3>
        ${cleanCompany && cleanCompany.toLowerCase() !== cleanName.toLowerCase()
          ? `<div class="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">${esc(cleanCompany)}</div>`
          : `<div class="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">${esc(cohortLabel)}</div>`
        }
        ${bio ? `<p class="text-xs text-slate-600 dark:text-slate-300 mt-3 leading-relaxed">${esc(bio)}</p>` : ""}
        <div class="grid grid-cols-2 gap-2.5 mt-5">
          <div class="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3">
            <div class="text-[10px] font-bold uppercase tracking-wider text-slate-500">Points</div>
            <div class="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">${pts}</div>
          </div>
          <div class="rounded-xl bg-slate-50 dark:bg-slate-800/70 p-3">
            <div class="text-[10px] font-bold uppercase tracking-wider text-slate-500">Rank</div>
            <div class="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">#${rankNum}${Number(row.tied_count) > 1 ? ` <span class="text-xs font-bold text-slate-500">(tied, ${Number(row.tied_count)} members)</span>` : ""}</div>
          </div>
        </div>
        ${sessDone !== null
          ? `<div class="mt-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 p-2.5 text-xs font-bold text-slate-600 dark:text-slate-300">Sessions: ${Number(sessDone)} / ${totalSess}</div>`
          : ""
        }
        ${(() => {
          const rawLi = String(row.linkedin_url || "").trim();
          const safeLi = rawLi && /^https?:\/\//i.test(rawLi) ? rawLi : (rawLi ? `https://${rawLi}` : "");
          const safeEmail = String(row.email || "").trim();
          if (!safeLi && !safeEmail) return "";
          return `<div class="mt-4 flex items-center justify-center gap-2">
            ${safeLi ? `<a href="${esc(safeLi)}" target="_blank" rel="noopener noreferrer" class="flex-1 py-2 px-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100 text-center transition">LinkedIn</a>` : ""}
            ${safeEmail ? `<a href="mailto:${esc(safeEmail)}" class="flex-1 py-2 px-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100 text-center transition">Email</a>` : ""}
          </div>`;
        })()}
        <button type="button" id="memberModalDoneBtn" class="mt-5 w-full py-2.5 rounded-xl bg-brand-charcoal dark:bg-amber-600 hover:opacity-95 text-white text-xs font-extrabold transition">Done</button>
      </div>
    `;
    document.body.appendChild(modal);

    const close = () => {
      modal.remove();
      document.removeEventListener("keydown", onKey);
    };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    document.addEventListener("keydown", onKey);
    modal.querySelector("#closeMemberModalBtn")?.addEventListener("click", close);
    modal.querySelector("#memberModalDoneBtn")?.addEventListener("click", close);
    modal.addEventListener("click", (e) => { if (e.target === modal) close(); });
  };

  host.querySelectorAll(".cohort-member-card").forEach((btn) => {
    btn.addEventListener("click", () => {
      const idx = Number(btn.getAttribute("data-member-idx"));
      if (Number.isFinite(idx) && lb[idx]) openMemberModal(lb[idx], idx);
    });
  });
}
function switchMainView(viewName, data) {
  const panels = {
    home: "homePanel",
    sessions: "sessionsPanel",
    leaderboard: "leaderboardPanel",
    badges: "badgesPanel",
    profile: "settingsPanel",
    admin: "adminManagerPanel"
  };

  const normalizedView = panels[viewName] ? viewName : "home";
  const isAdminView = normalizedView === "admin" && Boolean(data?.is_admin);
  const effectiveViewName = normalizedView === "admin" && !isAdminView ? "sessions" : normalizedView;
  adminShowAll = isAdminView;

  try {
    sessionStorage.setItem(ACTIVE_VIEW_STORAGE_KEY, effectiveViewName);
  } catch (_e) {}

  Object.values(panels).forEach((id) => {
    document.getElementById(id)?.classList.add("hidden");
  });
  document.getElementById(panels[effectiveViewName])?.classList.remove("hidden");

  const chatWidget = document.getElementById("kbChatWidget");
  if (chatWidget) {
    chatWidget.classList.toggle("hidden", isAdminView);
    if (isAdminView) {
      document.getElementById("kbChatPanel")?.classList.add("hidden");
      document.getElementById("kbChatBackdrop")?.classList.add("hidden");
    }
  }

  document.querySelectorAll(".top-nav-link").forEach((btn) => {
    const navKey = btn.getAttribute("data-nav");
    const active = navKey === effectiveViewName;
    if (navKey === "admin") {
      btn.className = active
        ? "top-nav-link px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-amber-600 text-white shadow-sm transition"
        : "top-nav-link px-3.5 py-1.5 rounded-lg text-xs font-extrabold text-amber-700 dark:text-amber-400 hover:bg-amber-100/70 transition";
    } else {
      btn.className = active
        ? "top-nav-link px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-brand-charcoal dark:bg-amber-600 text-white shadow-sm transition"
        : "top-nav-link px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-brand-charcoal dark:hover:text-white transition";
    }
  });

  if (effectiveViewName === "home" && data) {
    renderHomeView(data); /* duplicate 5-step card removed in favor of single unified session bar */
  } else if (effectiveViewName === "sessions" && data) {
    renderSessions(data.sessions || []);
  } else if (isAdminView && data) {
    if (window.__adminSessionsOpen) {
      renderAdminSessionsList(data);
    }
    if (window.__adminRosterOpen) {
      getAdminModule().then((m) => m.loadAdminRoster(getAdminCtx()));
    }
  }
}

function renderAdminSessionsList(data) {
  const host = document.getElementById("adminSessionsContainer");
  const pillsHost = document.getElementById("adminCohortPills");
  if (!host) return;

  const allSessions = data?.all_sessions || [];
  const tracks = Array.from(new Set(allSessions.map((s) => s.track_label))).filter(Boolean);

  if (!adminTrackFilter || adminTrackFilter === "ALL") {
    adminTrackFilter = tracks.includes(data?.active_track) ? data.active_track : (tracks[0] || "ALL");
  }

  if (pillsHost) {
    const pillItems = [...tracks, "ALL"];
    pillsHost.innerHTML = pillItems.map((t) => {
      const count = t === "ALL" ? allSessions.length : allSessions.filter((s) => s.track_label === t).length;
      const active = adminTrackFilter === t;
      const label = t === "ALL" ? `All (${count})` : `${escapeHtml(t)} (${count})`;
      return `<button type="button" data-track="${escapeHtml(t)}" class="admin-cohort-pill px-3 py-1.5 rounded-lg text-xs font-bold transition ${
        active
          ? "bg-brand-charcoal dark:bg-amber-600 text-white shadow-sm"
          : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
      }">${label}</button>`;
    }).join("");

    pillsHost.querySelectorAll(".admin-cohort-pill").forEach((btn) => {
      btn.onclick = () => {
        adminTrackFilter = btn.getAttribute("data-track");
        renderAdminSessionsList(data);
      };
    });
  }

  const list = getFilteredAdminSessions(data);
  host.innerHTML = list.map((s) => `
    <div class="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950/60 flex items-center justify-between gap-3">
      <div class="min-w-0">
        <div class="text-[11px] font-bold text-amber-700 dark:text-amber-400">${escapeHtml(s.track_label)} \u2022 ${formatSessionStartPT(s.starts_at)}</div>
        <div class="text-xs font-extrabold truncate">${escapeHtml(s.title)}</div>
        <div class="flex flex-wrap items-center gap-1 pt-1">
          ${s.description && !String(s.description).startsWith("Agenda and session details will be posted")
            ? `<span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">\u2713 Agenda</span>`
            : `<span class="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">No Agenda</span>`}
          ${s.slides_pdf_url
            ? `<span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">\u2713 Slides PDF</span>`
            : `<span class="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">No Slides</span>`}
          ${s.workbook_pdf_url
            ? `<span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">\u2713 Workbook PDF</span>`
            : `<span class="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">No Workbook</span>`}
          ${s.zoom_join_url
            ? `<span class="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">\u2713 Zoom</span>`
            : `<span class="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">Zoom Pending</span>`}
        </div>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <button type="button" data-toggle-active-sid="${escapeHtml(s.id)}" data-next-active="${s.force_active ? "0" : "1"}" class="admin-tab-toggle-active text-[11px] font-extrabold px-2.5 py-1.5 rounded-lg border transition ${s.force_active ? "border-emerald-500 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300" : "border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-500"}">${s.force_active ? "Active ✓" : "Activate"}</button>
        <button type="button" data-sid="${escapeHtml(s.id)}" class="admin-tab-edit-sess text-[11px] font-bold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-brand-charcoal">Edit</button>
      </div>
    </div>
  `).join("");

  host.querySelectorAll(".admin-tab-toggle-active").forEach((btn) => {
    btn.onclick = async () => {
      const sid = btn.getAttribute("data-toggle-active-sid");
      const nextActive = btn.getAttribute("data-next-active") === "1";
      btn.disabled = true;
      btn.textContent = "Saving...";
      try {
        const sb = await ensureSupabase();
        const { error } = await sb.rpc("admin_set_session_active", {
          p_session_id: sid,
          p_force_active: nextActive
        });
        if (error) throw error;
        showToast(nextActive ? `${sid} is now ACTIVE for all enrolled members!` : `${sid} returned to normal schedule.`);
        await loadAuthenticatedDashboard();
      } catch (err) {
        showToast(err.message || "Could not update session status.", true);
        btn.disabled = false;
      }
    };
  });

  host.querySelectorAll(".admin-tab-edit-sess").forEach((btn) => {
    btn.onclick = async () => {
      const s = list.find((x) => x.id === btn.getAttribute("data-sid"));
      if (s) {
        const adminMod = await getAdminModule();
        adminMod.openEditSessionModal(s, getAdminCtx());
      }
    };
  });
}

function getAdminCtx() {
  return {
    supabase,
    SUPABASE_URL,
    SUPABASE_ANON_KEY,
    dashboardState,
    adminShowAll,
    adminTrackFilter,
    escapeHtml,
    showToast,
    loadAuthenticatedDashboard,
    wireModalDismiss
  };
}

function setupTopNavigationAndAdmin(data) {
  const headerInner = document.querySelector("header > div");
  const navControls = document.getElementById("navUserControls");

  let centerNav = document.getElementById("primaryTopNav");
  if (!centerNav && headerInner && navControls) {
    centerNav = document.createElement("nav");
    centerNav.id = "primaryTopNav";
    centerNav.setAttribute("aria-label", "Primary portal navigation");
    centerNav.className = "flex flex-wrap items-center justify-center sm:justify-start gap-1 w-full sm:w-auto order-3 sm:order-none bg-slate-100/90 dark:bg-slate-800/90 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700";
    headerInner.insertBefore(centerNav, navControls);
  }

  if (centerNav) {
    centerNav.innerHTML = `
      <button type="button" data-nav="home" class="top-nav-link px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-brand-charcoal dark:bg-amber-600 text-white shadow-sm transition">Home</button>
      <button type="button" data-nav="sessions" class="top-nav-link px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-brand-charcoal dark:hover:text-white transition">Masterclass</button>
      <button type="button" data-nav="leaderboard" class="top-nav-link px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-brand-charcoal dark:hover:text-white transition">Leaderboard</button>
      <button type="button" data-nav="profile" class="top-nav-link px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-brand-charcoal dark:hover:text-white transition">Profile</button>
      ${data.is_admin ? `<button type="button" data-nav="admin" class="top-nav-link px-3.5 py-1.5 rounded-lg text-xs font-extrabold text-amber-700 dark:text-amber-400 hover:bg-amber-100/70 transition">Admin</button>` : ""}
    `;

    centerNav.querySelectorAll(".top-nav-link").forEach((btn) => {
      btn.onclick = () => switchMainView(btn.getAttribute("data-nav"), data);
    });
  }

  let adminPanel = document.getElementById("adminManagerPanel");
  if (!data.is_admin) {
    if (adminPanel) adminPanel.remove();
    return;
  }

  if (!adminPanel) {
    adminPanel = document.createElement("section");
    adminPanel.id = "adminManagerPanel";
    document.getElementById("dashboardView").appendChild(adminPanel);
  }

  adminPanel.className = `${adminShowAll ? "" : "hidden "}dash-panel rounded-2xl border border-amber-300 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-6`;
  adminPanel.innerHTML = `
    <div class="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-4">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 class="text-base font-extrabold text-brand-charcoal dark:text-white">Admin</h3>
          <p class="text-xs text-slate-600 dark:text-slate-400">Manage sessions, members, and admins.</p>
        </div>
        <form id="promoteAdminForm" class="flex items-center gap-2 w-full sm:w-auto">
          <input id="promoteEmailInput" type="email" required placeholder="teammate@foundersfirstcdc.org" class="w-full sm:w-60 text-xs px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <button type="submit" class="whitespace-nowrap shrink-0 text-xs font-bold px-3.5 py-1.5 rounded-lg bg-brand-charcoal text-white hover:bg-slate-800 transition">Grant Admin</button>
        </form>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" id="reloadAdminRosterBtn" class="whitespace-nowrap text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-brand-charcoal transition">Reload Users</button>
        <button type="button" id="adminBulkEnrollBtn" class="whitespace-nowrap text-xs font-extrabold px-3 py-1.5 rounded-lg bg-amber-600 text-white hover:bg-amber-700 transition">Bulk Enroll</button>
        <button type="button" id="adminReviewSwBtn" class="whitespace-nowrap text-xs font-extrabold px-3 py-1.5 rounded-lg border border-amber-500 text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100 transition">Activity</button>
        <button type="button" id="adminLivePollBtn" class="whitespace-nowrap inline-flex items-center gap-1.5 text-xs font-extrabold px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white transition"><span id="adminLivePollDot" class="hidden w-2 h-2 rounded-full bg-white animate-pulse"></span><span>Live Poll</span></button>
        <button type="button" id="adminAuditExportBtn" class="whitespace-nowrap text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-brand-charcoal transition">Export Audit CSV</button>
        <button type="button" id="adminExportCsvBtn" class="whitespace-nowrap text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-brand-charcoal transition">Export Activity CSV</button>
      </div>
    </div>

    <div class="space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 class="text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-400">Masterclass Sessions</h4>
          <p class="text-[11px] text-slate-600 dark:text-slate-400">Edit workshop dates and links.</p>
        </div>
        <button type="button" id="toggleAdminSessionsBtn" aria-expanded="false" aria-controls="adminSessionsCollapseBody"
          class="text-xs font-extrabold px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-brand-charcoal transition">
          Show Sessions
        </button>
      </div>
      <div id="adminSessionsCollapseBody" class="hidden space-y-3 pt-1">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span class="text-[11px] font-bold text-slate-600 dark:text-slate-400">Cohort</span>
          <div id="adminCohortPills" class="flex flex-wrap items-center gap-1.5"></div>
        </div>
        <div id="adminSessionsContainer" class="grid grid-cols-1 md:grid-cols-2 gap-2.5"></div>
      </div>
    </div>

    <div class="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 class="text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-400">Members</h4>
          <p class="text-[11px] text-slate-600 dark:text-slate-400">Edit cohort access.</p>
        </div>
        <button type="button" id="toggleAdminRosterBtn" aria-expanded="false" aria-controls="adminRosterCollapseBody"
          class="text-xs font-extrabold px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-brand-charcoal transition">
          Show Members
        </button>
      </div>
      <div id="adminRosterCollapseBody" class="hidden">
        <div id="adminRosterList" class="text-xs text-slate-600 dark:text-slate-400">Loading registered members...</div>
      </div>
    </div>

    <div class="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 class="text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-400">Completion</h4>
          <p class="text-[11px] text-slate-600 dark:text-slate-400">Track all 5 steps and emails.</p>
        </div>
        <button type="button" id="toggleAdminCompletionsBtn" aria-expanded="false" aria-controls="adminCompletionsCollapseBody"
          class="text-xs font-extrabold px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-brand-charcoal transition">
          Show Completion
        </button>
      </div>
      <div id="adminCompletionsCollapseBody" class="hidden">
        <div id="adminCompletionsMatrixList" class="text-xs text-slate-600 dark:text-slate-400">Loading module completion matrix...</div>
      </div>
    </div>

    <div class="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 class="text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-400">Outcomes</h4>
          <p class="text-[11px] text-slate-600 dark:text-slate-400">Cash receipts and W-2 hires.</p>
        </div>
        <button type="button" id="toggleAdminOutcomesBtn" aria-expanded="false" aria-controls="adminOutcomesCollapseBody"
          class="text-xs font-extrabold px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-brand-charcoal transition">
          Show Outcomes
        </button>
      </div>
      <div id="adminOutcomesCollapseBody" class="hidden">
        <div id="adminOutcomesList" class="text-xs text-slate-600 dark:text-slate-400">Loading outcomes report...</div>
      </div>
    </div>
  `;

  const setSessionsExpanded = (open) => {
    window.__adminSessionsOpen = open;
    const body = document.getElementById("adminSessionsCollapseBody");
    const toggleBtn = document.getElementById("toggleAdminSessionsBtn");
    if (body) body.classList.toggle("hidden", !open);
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
      toggleBtn.textContent = open ? "Hide Sessions" : "Show Sessions";
    }
    if (open) renderAdminSessionsList(data);
  };
  document.getElementById("toggleAdminSessionsBtn").onclick = () => setSessionsExpanded(!window.__adminSessionsOpen);
  if (window.__adminSessionsOpen) setSessionsExpanded(true);

  const setRosterExpanded = async (open) => {
    window.__adminRosterOpen = open;
    const body = document.getElementById("adminRosterCollapseBody");
    const toggleBtn = document.getElementById("toggleAdminRosterBtn");
    if (body) body.classList.toggle("hidden", !open);
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
      toggleBtn.textContent = open ? "Hide Members" : "Show Members";
    }
    if (open) {
      const adminMod = await getAdminModule();
      await adminMod.loadAdminRoster(getAdminCtx());
    }
  };
  document.getElementById("toggleAdminRosterBtn").onclick = () => setRosterExpanded(!window.__adminRosterOpen);
  if (window.__adminRosterOpen) setRosterExpanded(true);
  document.getElementById("reloadAdminRosterBtn").onclick = () => setRosterExpanded(true);

  const setCompletionsExpanded = async (open) => {
    window.__adminCompletionsOpen = open;
    const body = document.getElementById("adminCompletionsCollapseBody");
    const toggleBtn = document.getElementById("toggleAdminCompletionsBtn");
    if (body) body.classList.toggle("hidden", !open);
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
      toggleBtn.textContent = open ? "Hide Completion" : "Show Completion";
    }
    if (open) {
      const adminMod = await getAdminModule();
      await adminMod.loadAdminModuleCompletions(getAdminCtx());
    }
  };
  document.getElementById("toggleAdminCompletionsBtn").onclick = () => setCompletionsExpanded(!window.__adminCompletionsOpen);
  if (window.__adminCompletionsOpen) setCompletionsExpanded(true);

  const setOutcomesExpanded = async (open) => {
    window.__adminOutcomesOpen = open;
    const body = document.getElementById("adminOutcomesCollapseBody");
    const toggleBtn = document.getElementById("toggleAdminOutcomesBtn");
    if (body) body.classList.toggle("hidden", !open);
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-expanded", open ? "true" : "false");
      toggleBtn.textContent = open ? "Hide Outcomes" : "Show Outcomes";
    }
    if (open) {
      const adminMod = await getAdminModule();
      await adminMod.loadAdminOutcomesReport(getAdminCtx());
    }
  };
  document.getElementById("toggleAdminOutcomesBtn").onclick = () => setOutcomesExpanded(!window.__adminOutcomesOpen);
  if (window.__adminOutcomesOpen) setOutcomesExpanded(true);

  document.getElementById("adminBulkEnrollBtn").onclick = async () => {
    const adminMod = await getAdminModule();
    await adminMod.openBulkEnrollModal(getAdminCtx());
  };

  document.getElementById("adminReviewSwBtn").onclick = async () => {
    const adminMod = await getAdminModule();
    await adminMod.openAdminActivityWorkModal(getAdminCtx());
  };

  const adminLpBtn = document.getElementById("adminLivePollBtn");
  if (adminLpBtn) {
    adminLpBtn.onclick = async () => {
      const adminMod = await getAdminModule();
      const _lpSb = await ensureSupabase(); await adminMod.openLivePollModal({ sb: _lpSb,
        ...getAdminCtx(),
        sessions: [
          ...(dashboardState?.sessions || []),
          ...(dashboardState?.all_sessions || [])
        ].filter((s, i, arr) => s?.id && arr.findIndex((x) => x.id === s.id) === i)
      });
    };
  }

  document.getElementById("adminAuditExportBtn").onclick = async () => {
    const adminMod = await getAdminModule();
    await adminMod.openAdminAuditExportModal(getAdminCtx());
  };

  document.getElementById("adminExportCsvBtn").onclick = async () => {
    const adminMod = await getAdminModule();
    adminMod.openActivityExportModal(getAdminCtx());
  };

  document.getElementById("promoteAdminForm").onsubmit = async (e) => {
    e.preventDefault();
    const email = document.getElementById("promoteEmailInput").value.trim();
    if (!confirm(`Grant full Admin rights to ${email}?`)) return;
    const sb = await ensureSupabase();
    const { error } = await sb.rpc("admin_set_user_role", {
      p_target_email: email,
      p_new_role: "admin"
    });
    if (error) {
      showToast(error.message, true);
    } else {
      showToast(`${email} is now an Admin!`);
      document.getElementById("promoteEmailInput").value = "";
      const adminMod = await getAdminModule();
      await adminMod.loadAdminRoster(getAdminCtx());
    }
  };
}

function wireModalDismiss(modal) {
  if (!modal || modal.dataset.dismissWired) return;
  modal.dataset.dismissWired = "1";
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.add("hidden");
  });
}

document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  [
    "surveyModal",
    "activityWorkModal",
    "programRulesModal",
    "surveyMethodologyModal",
    "adminEditSessionModal",
    "adminBonusModal",
    "adminDmModal",
    "adminSwReviewModal",
    "adminManageCohortsModal",
    "adminBulkEnrollModal",
    "adminExportCsvModal"
  ].forEach((id) => {
    document.getElementById(id)?.classList.add("hidden");
  });
});

function renderLiveWorkshopBanner(liveSession, sessions) {
  const banner = document.getElementById("liveWorkshopCallout");
  if (!banner) return;

  if (!liveSession) {
    banner.className = "hidden";
    banner.innerHTML = "";
    return;
  }

  const fullSession = sessions.find((x) => x.id === liveSession.id) || liveSession;
  const dueText = getActivityWorkDueLabel(fullSession);

  banner.className = "rounded-xl border border-amber-300/80 dark:border-amber-700/70 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5";
  banner.innerHTML = `
    <div class="flex flex-wrap items-center gap-2 min-w-0">
      <span class="inline-flex items-center gap-1.5 text-[10px] font-extrabold bg-emerald-600 text-white px-2 py-0.5 rounded-full shrink-0">
        <span class="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>LIVE
      </span>
      <span class="text-xs font-bold text-brand-charcoal dark:text-white truncate">${escapeHtml(liveSession.title)}</span>
    </div>
    <div class="flex flex-wrap items-center gap-2 shrink-0">
      ${liveSession.checked_in
        ? `<span class="inline-flex items-center gap-1.5 text-[11px] font-bold px-3 py-1.5 rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>Checked In</span>`
        : `<button type="button" id="bannerCheckInBtn" class="text-[11px] font-extrabold px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition">Check In</button>`
      }
      ${liveSession.survey_open && !liveSession.survey_done
        ? `<button type="button" id="bannerSurveyBtn" class="text-[11px] font-extrabold px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white transition">Take Survey</button>`
        : `<button type="button" disabled class="text-[11px] font-bold px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed">Survey Done</button>`
      }
    </div>
  `;

  document.getElementById("bannerCheckInBtn")?.addEventListener("click", () => handleLiveCheckIn(liveSession.id));
  document.getElementById("bannerSurveyBtn")?.addEventListener("click", () => openSurveyModal(fullSession));
}


function toEmbedVideoUrl(rawUrl) {
  const url = String(rawUrl || "").trim();
  if (!url) return "";
  if (url.includes("player.vimeo.com/video/")) return url;
  const vimeoMatch = url.match(/vimeo\.com\/(?:video\/)?(\d+)(?:\/([a-f0-9]+))?/i);
  if (vimeoMatch) {
    const hashParam = vimeoMatch[2] ? `h=${vimeoMatch[2]}&` : "";
    return `https://player.vimeo.com/video/${vimeoMatch[1]}?${hashParam}title=0&byline=0&portrait=0&autopause=0&player_id=0&app_id=58479`;
  }
  return "";
}

function openRecordingModal(session) {
  const rawUrl = String(session.recording_url || "").trim();
  if (!rawUrl) return;
  const embedUrl = toEmbedVideoUrl(rawUrl);

  let modal = document.getElementById("sessionRecordingModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "sessionRecordingModal";
    modal.className = "fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4";
    document.body.appendChild(modal);
    wireModalDismiss(modal);
  }

  const closeAndStop = () => {
    modal.classList.add("hidden");
    const iframe = modal.querySelector("iframe");
    if (iframe) iframe.src = "";
  };

  modal.innerHTML = `
    <div class="bg-white dark:bg-slate-900 rounded-2xl max-w-4xl w-full p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <h3 class="text-base sm:text-lg font-extrabold truncate">${escapeHtml(session.title)}</h3>
          <p class="text-xs text-slate-500 dark:text-slate-400">Session Recording</p>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <a href="${escapeHtml(rawUrl)}" target="_blank" rel="noopener noreferrer" class="text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800">Open Link ↗</a>
          <button type="button" id="closeRecordingModalBtn" class="text-2xl leading-none font-bold text-slate-400 hover:text-slate-700 px-1">&times;</button>
        </div>
      </div>
      ${embedUrl
        ? `<div style="padding:56.25% 0 0 0;position:relative;" class="rounded-xl overflow-hidden bg-slate-950">
             <iframe src="${escapeHtml(embedUrl)}" frameborder="0" allow="autoplay; fullscreen; picture-in-picture; clipboard-write; encrypted-media; web-share" referrerpolicy="strict-origin-when-cross-origin" style="position:absolute;top:0;left:0;width:100%;height:100%;" title="${escapeHtml(session.title)}"></iframe>
           </div>`
        : `<div class="p-6 text-center rounded-xl bg-slate-50 dark:bg-slate-800 space-y-3">
             <p class="text-xs text-slate-600 dark:text-slate-300">This recording opens on an external page.</p>
             <a href="${escapeHtml(rawUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center justify-center px-4 py-2 rounded-xl bg-brand-charcoal dark:bg-amber-600 text-white text-xs font-extrabold">Watch Recording ↗</a>
           </div>`
      }
    </div>
  `;

  modal.classList.remove("hidden");
  document.getElementById("closeRecordingModalBtn")?.addEventListener("click", closeAndStop);
}

function openSurveyModal(s) {
  document.getElementById("surveySessionId").value = s.id;
  document.getElementById("surveyModalTitle").textContent = `Session Survey: ${s.title}`;
  document.getElementById("attendanceConfirmCheck").checked = false;
  document.getElementById("selectedNpsScore").value = "";
  document.querySelectorAll(".nps-score-btn").forEach((x) => x.classList.remove("bg-amber-600", "text-white"));
  document.getElementById("surveyCommentInput").value = "";
  const cashSel = document.getElementById("surveyCashReceiptsSelect");
  if (cashSel) cashSel.value = "";
  const hiresSel = document.getElementById("surveyNewHiresSelect");
  if (hiresSel) hiresSel.value = "0";
  clearInlineError(document.getElementById("surveyInlineError"));
  validateSurveyForm();
  document.getElementById("surveyModal").classList.remove("hidden");
}

async function openActivityWorkModal(s) {
  const dueText = getActivityWorkDueLabel(s);
  const win = getSessionWindowFor(s);
  document.getElementById("swSessionId").value = s.id;
  document.getElementById("swModalTitle").textContent = `Activity \u2022 ${s.title}`;
  const pdfUrl = s.activity_work_pdf_url || s.worksheet_pdf_url || "";
  const promptText = s.activity_work_prompt || "Complete your session Activity reflection, action steps, or upload your supporting PDF/image below.";
  const promptBox = document.getElementById("swModalPrompt");
  promptBox.innerHTML = `
    <div class="space-y-2">
      <div><strong>${escapeHtml(dueText)}</strong></div>
      <div>${escapeHtml(promptText)}</div>
      ${pdfUrl ? `<div class="pt-1"><a href="${escapeHtml(pdfUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-700 dark:text-amber-400 underline">Download Session Worksheet (PDF)</a></div>` : ""}
    </div>
  `;
  document.getElementById("swSubmissionText").value = "";
  document.getElementById("swDisclaimerCheck").checked = false;
  clearInlineError(document.getElementById("swInlineError"));

  const notice = document.getElementById("swPrereqNotice");
  const submitBtn = document.getElementById("submitSwBtn");
  if (win.state === "upcoming") {
    notice.textContent = `Opens 15 minutes before class starts (${formatSessionStartPT(win.opensAt)}).`;
    submitBtn.disabled = true;
  } else if (win.state === "closed") {
    notice.textContent = `Closed 15 minutes after the final workshop started so final scores can be tallied.`;
    submitBtn.disabled = true;
  } else {
    notice.textContent = `Open now until 15 minutes after the final workshop starts.`;
    submitBtn.disabled = false;
  }
  notice.classList.remove("hidden");
  document.getElementById("activityWorkModal").classList.remove("hidden");

  let prevBox = document.getElementById("myPrevActivityWorkBox");
  if (!prevBox) {
    prevBox = document.createElement("div");
    prevBox.id = "myPrevActivityWorkBox";
    promptBox.insertAdjacentElement("afterend", prevBox);
  }
  prevBox.className = "hidden";
  prevBox.innerHTML = "";

  try {
    const sb = await ensureSupabase();
    const { data: sub } = await sb.rpc("get_my_session_activity_work", { p_session_id: s.id });
    if (sub && sub.id) {
      const notes = sub.notes_text || sub.notes || sub.submission_text || sub.response_text || "";
      const path = sub.storage_object_path || sub.storage_path || sub.file_path || sub.attachment_path || "";
      let downloadHtml = "";
      if (path) {
        const { data: signed } = await sb.storage.from("cohort-activity-work").createSignedUrl(path, 3600);
        if (signed?.signedUrl) {
          const fileName = path.split("/").pop();
          downloadHtml = `<a href="${escapeHtml(signed.signedUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300 underline mt-1.5">View / Download Uploaded File (${escapeHtml(fileName)})</a>`;
        }
      }
      prevBox.className = "p-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 space-y-1";
      prevBox.innerHTML = `
        <div class="text-[11px] font-extrabold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">Your Submitted Activity</div>
        ${notes ? `<p class="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line">${escapeHtml(notes)}</p>` : ""}
        ${downloadHtml}
      `;
    }
  } catch (_err) {}
}

function renderSessions(sessions) {
  const container = document.getElementById("sessionsContainer");
  if (!container) return;
  container.className = "space-y-2.5";
  container.innerHTML = "";
  if (!window.__expandedSessions) window.__expandedSessions = new Set();

  (sessions || []).forEach((s) => {
    const win = getSessionWindowFor(s);
    const isLive = Boolean(s.checkin_open || s.force_checkin_open);
    const isUpcoming = win.state === "upcoming";
    const canSubmit = win.state === "open";
    const isExpanded = window.__expandedSessions.has(s.id) || isLive;
    const { completedCount, isFullComplete } = getModuleFiveStepState(s);

    const card = document.createElement("article");
    card.className = "bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden transition";

    const statusPill = isFullComplete
      ? `<span class="text-[11px] font-extrabold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 px-2.5 py-0.5 rounded-full shrink-0">5/5 Complete \u2713</span>`
      : isLive
        ? `<span class="text-[11px] font-bold bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full shrink-0">Live Now \u2022 ${completedCount}/5</span>`
        : isUpcoming
          ? `<span class="text-[11px] font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 px-2.5 py-0.5 rounded-full shrink-0">Upcoming</span>`
          : canSubmit
            ? `<span class="text-[11px] font-bold bg-amber-100 text-amber-800 px-2.5 py-0.5 rounded-full shrink-0">Open \u2022 ${completedCount}/5</span>`
            : `<span class="text-[11px] font-semibold bg-slate-100 text-slate-600 px-2.5 py-0.5 rounded-full shrink-0">Closed \u2022 ${completedCount}/5</span>`;

    const startText = formatSessionStartPT(s.starts_at);
    const opensShortText = formatShortDatePT(s.starts_at);
    const cleanShortTitle = String(s.title || "").replace(/^Passport Community\s+/i, "");

    const isCheckedIn = Boolean(s.checked_in || s.checked_in_live);
    const checkInLabel = isCheckedIn ? "Checked In \u2713" : "Check-in";
    const surveyLabel = s.survey_done
      ? "Survey Done \u2713"
      : canSubmit
        ? "Session Survey (+100 pts)"
        : isUpcoming
          ? `Session Survey \u2014 Opens ${opensShortText}`
          : "Session Survey \u2014 Closed";
    const swLabel = s.activity_work_done
      ? "Activity Submitted \u2713"
      : canSubmit
        ? "Submit Activity (+100 pts)"
        : isUpcoming
          ? `Activity \u2014 Opens ${opensShortText}`
          : "Activity \u2014 Closed";

    const slidesBtnHtml = s.slides_pdf_url && canSubmit
      ? `<a href="${escapeHtml(s.slides_pdf_url)}" target="_blank" rel="noopener noreferrer" download class="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-extrabold border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-brand-charcoal transition">Download Slides (PDF)</a>`
      : `<button type="button" disabled class="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-800 text-slate-400 opacity-50 cursor-not-allowed">${s.slides_pdf_url ? (isUpcoming ? "Slides (PDF) \u2014 Locked Until Class" : "Slides (PDF) \u2014 Closed") : "Slides (PDF) \u2014 Coming Soon"}</button>`;

    const workbookBtnHtml = s.workbook_pdf_url && canSubmit
      ? `<a href="${escapeHtml(s.workbook_pdf_url)}" data-workbook-session="${escapeHtml(s.id)}" target="_blank" rel="noopener noreferrer" download class="workbook-dl-link inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-extrabold border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:border-brand-charcoal transition">Download Workbook (PDF)</a>`
      : `<button type="button" disabled class="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-800 text-slate-400 opacity-50 cursor-not-allowed">${s.workbook_pdf_url ? (isUpcoming ? "Workbook (PDF) \u2014 Locked Until Class" : "Workbook (PDF) \u2014 Closed") : "Workbook (PDF) \u2014 Coming Soon"}</button>`;

    const recordingBtnHtml = s.recording_url
      ? `<button type="button" data-action="recording" data-id="${escapeHtml(s.id)}" class="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-extrabold border border-amber-400 dark:border-amber-600 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300 hover:bg-amber-100 transition">Watch Recording</button>`
      : `<button type="button" disabled class="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-800 text-slate-400 opacity-50 cursor-not-allowed">Recording: Soon</button>`;


    card.innerHTML = `
      <button type="button" data-toggle-session="${escapeHtml(s.id)}" aria-expanded="${isExpanded ? "true" : "false"}"
        class="w-full px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition">
        <div class="min-w-0 space-y-0.5">
          <div class="text-sm sm:text-base font-extrabold text-brand-charcoal dark:text-white truncate">${escapeHtml(cleanShortTitle)}</div>
          <div class="text-[11px] font-semibold text-slate-600 dark:text-slate-400">${escapeHtml(startText)}</div>
        </div>
        <div class="flex items-center gap-2.5 shrink-0">
          ${statusPill}
          <span class="session-chevron text-xs font-extrabold text-slate-500 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">${isExpanded ? "Hide \u25B2" : "Open \u25BC"}</span>
        </div>
      </button>

      <div data-session-body="${escapeHtml(s.id)}" class="${isExpanded ? "" : "hidden"} px-5 pb-5 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-4">
        <p class="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 p-3 rounded-xl">
          ${escapeHtml(s.description || "Agenda posts before class.")}
        </p>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2">
          ${slidesBtnHtml}
          ${workbookBtnHtml}
          ${recordingBtnHtml}
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button type="button" data-action="checkin" data-id="${escapeHtml(s.id)}"
            ${!isLive || isCheckedIn ? "disabled" : ""}
            class="w-full py-2.5 px-3 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 disabled:opacity-40">
            ${checkInLabel}
          </button>
          <button type="button" data-action="survey" data-id="${escapeHtml(s.id)}"
            ${!canSubmit ? "disabled" : ""}
            class="w-full py-2.5 px-3 rounded-xl text-xs font-bold bg-brand-charcoal dark:bg-amber-600 text-white disabled:opacity-40">
            ${surveyLabel}
          </button>
          <button type="button" data-action="sw" data-id="${escapeHtml(s.id)}"
            ${!canSubmit ? "disabled" : ""}
            class="w-full py-2.5 px-3 rounded-xl text-xs font-bold border border-brand-charcoal dark:border-amber-500 text-brand-charcoal dark:text-amber-300 disabled:opacity-40">
            ${swLabel}
          </button>
        </div>
      </div>
    `;

    const toggleBtn = card.querySelector(`[data-toggle-session="${s.id}"]`);
    const bodyEl = card.querySelector(`[data-session-body="${s.id}"]`);
    const chevEl = card.querySelector(".session-chevron");
    toggleBtn?.addEventListener("click", () => {
      const nextOpen = bodyEl.classList.contains("hidden");
      bodyEl.classList.toggle("hidden", !nextOpen);
      toggleBtn.setAttribute("aria-expanded", nextOpen ? "true" : "false");
      if (chevEl) chevEl.textContent = nextOpen ? "Hide \u25B2" : "Open \u25BC";
      if (nextOpen) window.__expandedSessions.add(s.id);
      else window.__expandedSessions.delete(s.id);
    });

    card.querySelector(".workbook-dl-link")?.addEventListener("click", () => {
      recordLocalEngagement(s.id, "workbook_downloaded");
      renderHeroModuleCompletionTracker(dashboardState);
      renderSessions(dashboardState?.sessions || []);
    });

    card.querySelector('[data-action="checkin"]')?.addEventListener("click", () => handleLiveCheckIn(s.id));
    card.querySelector('[data-action="survey"]')?.addEventListener("click", () => openSurveyModal(s));
    card.querySelector('[data-action="sw"]')?.addEventListener("click", () => openActivityWorkModal(s));
    card.querySelector('[data-action="recording"]')?.addEventListener("click", () => openRecordingModal(s));

    container.appendChild(card);
  });
}

function getOrderedTracksForLeaderboard(defaultTrack) {
  const isAdmin = Boolean(dashboardState?.is_admin);
  const enrolledTracks = [
    defaultTrack,
    ...(dashboardState?.assigned_tracks || []),
    ...(dashboardState?.sessions || []).map((s) => s.track_label)
  ].filter((t) => t && t !== "ALL");

  const pool = enrolledTracks;

  const merged = Array.from(new Set(pool));
  return merged.sort((a, b) => {
    if (a === defaultTrack) return -1;
    if (b === defaultTrack) return 1;
    return b.localeCompare(a, undefined, { numeric: true });
  });
}

async function selectLeaderboardTrack(trackLabel) {
  const sb = await ensureSupabase();
  const container = document.getElementById("leaderboardContainer");
  if (!container) return;
  const { data, error } = await sb.rpc("get_track_leaderboard", { p_track_label: trackLabel });
  if (error || !data) {
    showToast(error?.message || "Unable to load standings for " + trackLabel, true);
    return;
  }
  renderLeaderboard(data.standings || [], data.track_label || trackLabel, Boolean(data.is_locked));
}

// ENTERPRISE BENCHMARK #2: Minimalist Interactive Leaderboard (Headshot or Initials Only)
function getInitials(name) {
  const clean = String(name || "").replace(/^@+/, "").trim();
  if (!clean) return "?";
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return clean.slice(0, 2).toUpperCase();
}

function renderAvatarCircle(avatarUrl, alias, sizeClasses = "w-8 h-8 text-xs") {
  const initials = escapeHtml(getInitials(alias));
  if (avatarUrl) {
    return `<span class="inline-flex items-center justify-center ${sizeClasses} rounded-full bg-slate-200 dark:bg-slate-800 font-extrabold text-slate-700 dark:text-slate-200 overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700"><img src="${escapeHtml(avatarUrl)}" alt="" loading="lazy" decoding="async" class="w-full h-full object-cover" onerror="this.parentElement.textContent='${initials}'" /></span>`;
  }
  return `<span class="inline-flex items-center justify-center ${sizeClasses} rounded-full bg-slate-200 dark:bg-slate-800 font-extrabold text-slate-700 dark:text-slate-200 shrink-0">${initials}</span>`;
}

function renderLeaderboard(rawStandings, trackLabel, isLocked) {
  const container = document.getElementById("leaderboardContainer");
  if (!container) return;
  const standings = withCompetitionRanks(rawStandings || []);
  const tracks = getOrderedTracksForLeaderboard(dashboardState?.active_track || trackLabel);
  let visibleCount = 25;
  let selectedAlias = null;

  const meIdx = standings.findIndex((r) => r.is_me);
  const meRow = meIdx >= 0 ? standings[meIdx] : null;
  const nextAboveRow = meIdx > 0 ? standings[meIdx - 1] : null;

  let gapBannerHtml = "";
  if (meRow && (nextAboveRow || meRow.tied_count > 1)) {
    const gap = nextAboveRow ? Math.max(0, Number(nextAboveRow.score) - Number(meRow.score)) : 0;
    const cleanNextAlias = nextAboveRow ? String(nextAboveRow.alias || "").replace(/^@+/, "") : "";
    const tiedOthers = Number(meRow.tied_count) - 1;
    gapBannerHtml = `
      <div class="rounded-xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/70 px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
        <span class="font-extrabold text-brand-charcoal dark:text-white">Your Rank: #${Number(meRow.rank)} (${Number(meRow.score).toLocaleString()} pts)</span>
        <span class="font-semibold text-slate-700 dark:text-slate-300">
          ${tiedOthers > 0
            ? `Tied for #${Number(meRow.rank)} with ${tiedOthers} other${tiedOthers === 1 ? "" : "s"}`
            : `${gap.toLocaleString()} pts behind #${Number(nextAboveRow.rank)} ${escapeHtml(cleanNextAlias)}`}
        </span>
      </div>
    `;
  }

  let liveOnlyFilter = false;
  const liveCount = standings.filter((r) => r.is_checked_in_live).length;

  const renderPage = () => {
    const filteredStandings = liveOnlyFilter ? standings.filter((r) => r.is_checked_in_live) : standings;
    const slice = filteredStandings.slice(0, visibleCount);
    const activeDetailRow = selectedAlias
      ? standings.find((r) => String(r.alias || "").replace(/^@+/, "") === selectedAlias)
      : null;

    let detailDrawerHtml = "";
    if (activeDetailRow) {
      const cleanD = String(activeDetailRow.alias || "").replace(/^@+/, "");
      const scoreVal = Number(activeDetailRow.score || 50);
      const estSessions = Math.max(0, Math.min(8, Math.floor((scoreVal - 50) / 100)));
      const tierLabel = scoreVal >= 850 ? "Gold Cohort Leader" : scoreVal >= 450 ? "Momentum Builder" : scoreVal >= 150 ? "Active Executor" : "Cohort Member";
      detailDrawerHtml = `
        <div class="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/60 dark:bg-amber-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            ${renderAvatarCircle(activeDetailRow.avatar_url, cleanD, "w-11 h-11 text-sm")}
            <div class="min-w-0">
              <div class="flex flex-wrap items-center gap-2">
                <span class="text-sm font-extrabold text-brand-charcoal dark:text-white">${escapeHtml(cleanD)}</span>
                <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">Rank #${Number(activeDetailRow.rank)}${Number(activeDetailRow.tied_count) > 1 ? ` (tied, ${Number(activeDetailRow.tied_count)} members)` : ""}</span>
                <span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">${tierLabel}</span>
              </div>
              <div class="text-xs text-slate-600 dark:text-slate-300 mt-1">
                ${scoreVal.toLocaleString()} total pts in ${escapeHtml(trackLabel)}
              </div>
            </div>
          </div>
          <button type="button" id="closeLbDetailBtn" class="self-start sm:self-center text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">Close</button>
        </div>
      `;
    }

    container.innerHTML = `
      <div class="space-y-4">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3"><div class="flex items-center gap-2 shrink-0"><h3 class="text-base sm:text-lg font-extrabold whitespace-nowrap">${isLocked ? "Final Standings" : "Leaderboard"} \u2022 ${escapeHtml(trackLabel)}</h3>
            <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full ${isLocked ? "bg-amber-100 text-amber-800" : liveCount > 0 ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300" : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"}">
              ${isLocked ? "Final" : liveCount > 0 ? "Live" : "Active"}
            </span>
          </div>
          ${tracks.length > 0 ? `
          <div class="flex items-center gap-2 shrink-0">
            <label for="lbTrackSelect" class="sr-only">Select Cohort</label>
            <select id="lbTrackSelect" aria-label="Select Cohort" class="text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-brand-charcoal dark:text-white cursor-pointer focus:outline-none">
              ${tracks.map((t) => {
                const active = t === trackLabel;
                const isPrimary = t === (dashboardState?.active_track || "Masterclass 5");
                return `<option value="${escapeHtml(t)}" ${active ? "selected" : ""}>${escapeHtml(t)}${isPrimary ? " ★" : ""}</option>`;
              }).join("")}
            </select>
          </div>` : ""}
        </div>

        ${gapBannerHtml}
        

        <div class="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 px-2">
          <span></span>
          ${liveCount > 0 ? `
          <div class="inline-flex items-center gap-1 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-full">
            <button type="button" id="lbFilterAllBtn" class="px-2.5 py-0.5 rounded-full font-bold transition ${!liveOnlyFilter ? "bg-white dark:bg-slate-900 text-brand-charcoal dark:text-white shadow-xs" : "text-slate-500 dark:text-slate-400 hover:text-brand-charcoal"}">All (${standings.length})</button>
            <button type="button" id="lbFilterLiveBtn" class="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold transition ${liveOnlyFilter ? "bg-emerald-600 text-white shadow-xs" : "text-emerald-700 dark:text-emerald-400 hover:text-emerald-800"}"><span class="w-1.5 h-1.5 rounded-full ${liveOnlyFilter ? "bg-white" : "bg-emerald-500"} animate-pulse"></span>Live (${liveCount})</button>
          </div>` : `<span>${standings.length} Member${standings.length === 1 ? "" : "s"}</span>`}
        </div>

        <div class="divide-y divide-slate-100 dark:divide-slate-800">
          ${slice.length === 0
            ? `<p class="text-xs text-slate-500 py-6 text-center">No standings posted for ${escapeHtml(trackLabel)} yet.</p>`
            : slice.map((row) => {
                const cleanRowAlias = String(row.alias || "").replace(/^@+/, "");
                const isSelected = selectedAlias === cleanRowAlias;
                const rankNum = Number(row.rank);
                const rankBadge = formatRankLabel(rankNum);
                return `
                  <button type="button" data-lb-alias="${escapeHtml(cleanRowAlias)}"
                    class="lb-member-row w-full text-left py-3 px-2.5 flex items-center justify-between gap-2 rounded-xl transition hover:bg-slate-50 dark:hover:bg-slate-800/60 ${
                      isSelected ? "ring-1 ring-amber-400 bg-amber-50/50 dark:bg-amber-950/20" : row.is_me ? "bg-amber-50/40 dark:bg-amber-950/20" : ""
                    }">
                    <div class="flex items-center gap-3 min-w-0">
                      <span class="text-xs font-extrabold w-7 shrink-0 ${rankNum <= 3 ? "text-amber-700 dark:text-amber-400" : "text-slate-400"}">${rankBadge}</span>
                      <div class="relative shrink-0">${renderAvatarCircle(row.avatar_url, cleanRowAlias, "w-8 h-8 text-xs")}${row.is_checked_in_live ? '<span title="Checked in live" aria-label="Checked in live" class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-500 ring-2 ring-white dark:ring-slate-900"></span>' : ""}</div>
                      <div class="min-w-0">
                        <div class="flex items-center gap-1.5">
                          <span class="text-sm font-bold text-brand-charcoal dark:text-white truncate">${escapeHtml(cleanRowAlias)}</span>
                          ${row.is_me ? '<span class="text-[10px] font-extrabold bg-amber-600 text-white px-2 py-0.5 rounded-full shrink-0">You</span>' : ""}
                        </div>
                      </div>
                    </div>
                    <div class="flex items-center gap-2 shrink-0">
                      <span class="text-sm font-extrabold tabular-nums text-brand-charcoal dark:text-white">${Number(row.score).toLocaleString()} pts</span>
                      <span class="text-[11px] text-slate-400">\u203A</span>
                    </div>
                  </button>
                `;
              }).join("")
          }
        </div>
        ${visibleCount < standings.length ? `<div class="pt-2 text-center"><button type="button" id="authLbShowMoreBtn" class="text-xs font-bold px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-brand-charcoal">Show More (${standings.length - visibleCount} remaining)</button></div>` : ""}
      </div>
    `;

    document.getElementById("lbTrackSelect")?.addEventListener("change", (e) => {
      const nextTrack = e.target.value;
      if (nextTrack && nextTrack !== trackLabel) {
        selectedAlias = null;
        selectLeaderboardTrack(nextTrack);
      }
    });

    container.querySelectorAll(".lb-member-row").forEach((btn) => {
      btn.onclick = () => {
        const clicked = btn.getAttribute("data-lb-alias");
        selectedAlias = selectedAlias === clicked ? null : clicked;
        renderPage();
      };
    });

    document.getElementById("closeLbDetailBtn")?.addEventListener("click", () => {
      selectedAlias = null;
      renderPage();
    });

    document.getElementById("lbFilterAllBtn")?.addEventListener("click", () => { liveOnlyFilter = false; renderPage(); });
    document.getElementById("lbFilterLiveBtn")?.addEventListener("click", () => { liveOnlyFilter = true; renderPage(); });
    document.getElementById("authLbShowMoreBtn")?.addEventListener("click", () => {
      visibleCount += 25;
      renderPage();
    });
  };

  renderPage();
}
function setupModalsAndInputs() {
  const grid = document.getElementById("npsButtonGrid");
  if (grid && grid.children.length === 0) {
    for (let i = 0; i <= 10; i++) {
      const b = document.createElement("button");
      b.type = "button";
      b.textContent = i;
      b.className = "nps-score-btn py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold";
      b.addEventListener("click", () => {
        document.getElementById("selectedNpsScore").value = i;
        document.querySelectorAll(".nps-score-btn").forEach((x) => x.classList.remove("bg-amber-600", "text-white"));
        b.classList.add("bg-amber-600", "text-white");
        validateSurveyForm();
      });
      grid.appendChild(b);
    }
  }

  document.getElementById("surveyCommentInput")?.addEventListener("input", debounce(validateSurveyForm, 100));
  document.getElementById("attendanceConfirmCheck")?.addEventListener("change", validateSurveyForm);
  document.getElementById("closeSurveyModalBtn")?.addEventListener("click", () => document.getElementById("surveyModal").classList.add("hidden"));
  document.getElementById("cancelSurveyBtn")?.addEventListener("click", () => document.getElementById("surveyModal").classList.add("hidden"));

  const rulesModal = document.getElementById("programRulesModal");
  const closeRules = () => rulesModal?.classList.add("hidden");
  document.getElementById("openProgramRulesBtn")?.addEventListener("click", () => rulesModal?.classList.remove("hidden"));
  document.getElementById("closeProgramRulesBtn")?.addEventListener("click", closeRules);
  document.getElementById("doneProgramRulesBtn")?.addEventListener("click", closeRules);

  const methModal = document.getElementById("surveyMethodologyModal");
  const closeMeth = () => methModal?.classList.add("hidden");
  document.getElementById("openSurveyMethodologyBtn")?.addEventListener("click", () => methModal?.classList.remove("hidden"));
  document.getElementById("closeMethodologyModalBtn")?.addEventListener("click", closeMeth);
  document.getElementById("doneMethodologyModalBtn")?.addEventListener("click", closeMeth);

  document.getElementById("surveySubmitForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const surveyErr = document.getElementById("surveyInlineError");
    clearInlineError(surveyErr);
    const sessionId = document.getElementById("surveySessionId").value;
    const session = findSessionById(sessionId);
    if (session) {
      const win = getSessionWindowFor(session);
      if (win.state === "upcoming") {
        showInlineError(surveyErr, `This survey opens ${formatSessionStartPT(win.opensAt)}.`);
        return;
      }
      if (win.state === "closed") {
        showInlineError(surveyErr, `This survey closed ${formatShortDatePT(win.closesAt)}.`);
        return;
      }
    }
    const cashTrend = document.getElementById("surveyCashReceiptsSelect")?.value || null;
    const newHires = Number(document.getElementById("surveyNewHiresSelect")?.value || 0);

    const sb = await ensureSupabase();
    const { data, error } = await sb.rpc("submit_attendance_checkin", {
      p_session_id: sessionId,
      p_nps_score: Number(document.getElementById("selectedNpsScore").value),
      p_feedback_text: document.getElementById("surveyCommentInput").value.trim(),
      p_cash_receipts_trend: cashTrend,
      p_new_ft_hires_count: newHires
    });
    if (error) {
      showInlineError(surveyErr, error.message);
    } else {
      savePrivateMomentumEntry(sessionId, cashTrend, newHires);
      document.getElementById("surveyModal").classList.add("hidden");
      showToast(`Session Survey submitted! +${data.points_awarded} pts \u2022 Activity unlocked`); if (data?.module_completed) triggerModuleCompletionEmail(sessionId);
      await loadAuthenticatedDashboard();
    }
  });

  const fileInput = document.getElementById("swFileInput");
  const fileLabel = document.getElementById("swFileLabel");
  const clearBtn = document.getElementById("clearSwFileBtn");

  fileInput?.addEventListener("change", () => {
    const f = fileInput.files?.[0];
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) {
      showInlineError(document.getElementById("swInlineError"), "File must be 10MB or smaller.");
      fileInput.value = "";
      return;
    }
    fileLabel.textContent = f.name;
    clearBtn.classList.remove("hidden");
  });

  clearBtn?.addEventListener("click", () => {
    fileInput.value = "";
    fileLabel.textContent = "Choose PDF, Excel, Slides, Doc, or Image...";
    clearBtn.classList.add("hidden");
  });

  document.getElementById("closeSwModalBtn")?.addEventListener("click", () => document.getElementById("activityWorkModal").classList.add("hidden"));
  document.getElementById("cancelSwBtn")?.addEventListener("click", () => document.getElementById("activityWorkModal").classList.add("hidden"));

  document.getElementById("activityWorkSubmitForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const swErr = document.getElementById("swInlineError");
    clearInlineError(swErr);
    const sessionId = document.getElementById("swSessionId").value;
    const session = findSessionById(sessionId);
    if (session) {
      const win = getSessionWindowFor(session);
      if (win.state === "upcoming") {
        showInlineError(swErr, `Activity for this session opens ${formatSessionStartPT(win.opensAt)}. Your notes and file are still in this form \u2014 come back then.`);
        return;
      }
      if (win.state === "closed") {
        showInlineError(swErr, `Activity for this session closed ${formatShortDatePT(win.closesAt)}.`);
        return;
      }

    }
    if (!document.getElementById("swDisclaimerCheck").checked) {
      showInlineError(swErr, "Please accept the submission terms.");
      return;
    }

    const notesText = document.getElementById("swSubmissionText").value.trim();
    const file = fileInput.files?.[0] || null;
    if (notesText.length < 10 && !file) {
      showInlineError(swErr, "Enter 10+ characters of notes or attach a file.");
      return;
    }

    const sb = await ensureSupabase();
    let storagePath = null;
    if (file) {
      const { data: u } = await sb.auth.getUser();
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      storagePath = `${u.user.id}/${sessionId}-${Date.now()}-${safeName}`;
      const { error: upErr } = await sb.storage.from("cohort-activity-work").upload(storagePath, file);
      if (upErr) {
        showInlineError(swErr, upErr.message);
        return;
      }
    }

    const { data, error } = await sb.rpc("submit_activity_work_entry", {
      p_session_id: sessionId,
      p_notes_text: notesText || null,
      p_storage_path: storagePath,
      p_disclaimer_accepted: true,
      p_timezone: getUserTimezone()
    });
    if (error) {
      showInlineError(swErr, error.message);
    } else {
      document.getElementById("activityWorkModal").classList.add("hidden");
      showToast(`Activity submitted! +${data.points_awarded} pts`); if (data?.module_completed) triggerModuleCompletionEmail(sessionId);
      await loadAuthenticatedDashboard();
    }
  });
}

function validateSurveyForm() {
  const len = document.getElementById("surveyCommentInput").value.trim().length;
  document.getElementById("commentCharCounter").textContent = `${len} / 34+ chars`;
  const ok = len >= 34 && document.getElementById("selectedNpsScore").value !== "" && document.getElementById("attendanceConfirmCheck").checked;
  document.getElementById("submitSurveyBtn").disabled = !ok;
}

async function ensureKnowledgeLoaded() {
  if (knowledgeEntries !== null) return knowledgeEntries;
  try {
    const res = await fetch("./knowledge.txt?v=20270101150100");
    if (res.ok) {
      const raw = await res.text();
      knowledgeEntries = raw.split("===").map((b) => b.trim()).filter(Boolean).map((b) => {
        const qMatch = b.match(/^Q:\s*(.+)$/m);
        const aMatch = b.match(/A:\s*([\s\S]+)$/);
        const kMatch = b.match(/^KEYWORDS:\s*(.+)$/m);
        return {
          question: qMatch ? qMatch[1].trim() : "",
          keywords: kMatch ? kMatch[1].toLowerCase().split(",").map((s) => s.trim()).filter(Boolean) : [],
          answer: aMatch ? aMatch[1].trim() : ""
        };
      });
      return knowledgeEntries;
    }
  } catch (_e) {}
  knowledgeEntries = [];
  return knowledgeEntries;
}

const FAQ_STOP_WORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "by", "can", "do", "does", "for",
  "from", "get", "how", "i", "in", "is", "it", "me", "my", "of", "on", "or",
  "that", "the", "this", "to", "what", "when", "where", "who", "why", "with", "you", "your"
]);

function findBestKnowledgeMatch(query, entries) {
  const norm = String(query || "").toLowerCase().replace(/[^a-z0-9:\s-]/g, " ").replace(/\s+/g, " ").trim();
  if (!norm || !Array.isArray(entries) || !entries.length) return null;
  const tokens = norm.split(" ").filter((w) => w.length >= 2 && !FAQ_STOP_WORDS.has(w));
  const tokenSet = new Set(tokens);

  let bestEntry = null;
  let bestScore = 0;

  for (const entry of entries) {
    let score = 0;
    for (const kw of entry.keywords || []) {
      if (!kw) continue;
      if (kw.includes(" ")) {
        if (norm.includes(kw)) score += 4;
      } else if (tokenSet.has(kw)) {
        score += 3;
      } else if (kw.length >= 4 && norm.includes(kw)) {
        score += 1;
      }
    }
    const qLower = (entry.question || "").toLowerCase().replace(/[^a-z0-9:\s-]/g, " ");
    const aLower = (entry.answer || "").toLowerCase().replace(/[^a-z0-9:\s-]/g, " ");
    const qTokens = new Set(qLower.split(/\s+/).filter((w) => w.length >= 2 && !FAQ_STOP_WORDS.has(w)));
    const aTokens = new Set(aLower.split(/\s+/).filter((w) => w.length >= 2 && !FAQ_STOP_WORDS.has(w)));
    for (const t of tokenSet) {
      if (qTokens.has(t)) score += 2;
      else if (aTokens.has(t)) score += 0.5;
    }
    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  }

  return bestScore >= 2 ? bestEntry : null;
}

async function askFaqConciergeEdge(question, history) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    let bearer = SUPABASE_ANON_KEY;
    if (supabase) {
      try {
        const { data: sessionData } = await supabase.auth.getSession();
        if (sessionData?.session?.access_token) {
          bearer = sessionData.session.access_token;
        }
      } catch (_e) {}
    }
    const res = await fetch(`${SUPABASE_URL}/functions/v1/faq-concierge`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${bearer}`
      },
      body: JSON.stringify({
        question: question.slice(0, 300),
        history: (history || []).slice(-4)
      }),
      signal: controller.signal
    });
    if (!res.ok) return null;
    const data = await res.json();
    const answer = typeof data?.answer === "string" ? data.answer.trim() : "";
    return answer || null;
  } catch (_e) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function setupKnowledgeChatWidget() {
  const panel = document.getElementById("kbChatPanel");
  const backdrop = document.getElementById("kbChatBackdrop");
  const chatHistory = [];
  const setChatOpen = async (open) => {
    panel?.classList.toggle("hidden", !open);
    if (backdrop) backdrop.classList.toggle("hidden", !open || window.innerWidth >= 640);
    if (open) await ensureKnowledgeLoaded();
  };
  document.getElementById("toggleKbChatBtn")?.addEventListener("click", () => setChatOpen(panel.classList.contains("hidden")));
  document.getElementById("closeKbChatBtn")?.addEventListener("click", () => setChatOpen(false));
  backdrop?.addEventListener("click", () => setChatOpen(false));

  document.querySelectorAll(".concierge-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const q = chip.getAttribute("data-concierge-q");
      const input = document.getElementById("kbChatInput");
      const form = document.getElementById("kbChatForm");
      if (input && form && q) {
        input.value = q;
        form.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
      }
    });
  });

  document.getElementById("kbChatForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = document.getElementById("kbChatInput");
    const submitBtn = e.currentTarget.querySelector('button[type="submit"]');
    const q = inp.value.trim().slice(0, 300);
    if (!q) return;
    inp.value = "";
    const feed = document.getElementById("kbChatMessages");

    feed.insertAdjacentHTML(
      "beforeend",
      `<div class="ml-auto max-w-[85%] bg-brand-charcoal text-white rounded-2xl px-3 py-2">${escapeHtml(q)}</div>`
    );
    const pendingEl = document.createElement("div");
    pendingEl.className = "mr-auto max-w-[90%] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl px-3 py-2 text-slate-500 dark:text-slate-400 italic";
    pendingEl.textContent = "Thinking...";
    feed.appendChild(pendingEl);
    feed.scrollTop = feed.scrollHeight;

    if (submitBtn) submitBtn.disabled = true;
    let answer = null;
    try {
      const edgeAnswer = await askFaqConciergeEdge(q, chatHistory);
      if (edgeAnswer) {
        answer = edgeAnswer;
      } else {
        const entries = await ensureKnowledgeLoaded();
        const match = findBestKnowledgeMatch(q, entries);
        answer = match
          ? match.answer
          : "Check your cohort guide, email Julie Sanchez (jsanchez@f1stcp.com) for schedule questions, or email David Resetar (dresetar@f1stcp.com) for account support.";
      }
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }

    pendingEl.className = "mr-auto max-w-[90%] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl px-3 py-2 whitespace-pre-line";
    pendingEl.textContent = answer;
    chatHistory.push({ role: "user", text: q }, { role: "model", text: answer.slice(0, 400) });
    if (chatHistory.length > 4) chatHistory.splice(0, chatHistory.length - 4);
    feed.scrollTop = feed.scrollHeight;
  });
}

(function initStandardAuthUI() {
  const tabSignInBtn = document.getElementById("tabSignInBtn");
  const tabSignUpBtn = document.getElementById("tabSignUpBtn");
  const signInForm = document.getElementById("signInForm");
  const signUpForm = document.getElementById("signUpForm");

  if (!tabSignInBtn || !tabSignUpBtn || !signInForm || !signUpForm) return;

  tabSignInBtn.addEventListener("click", () => {
    tabSignInBtn.className = "flex-1 py-2.5 rounded-lg text-xs font-extrabold bg-brand-charcoal text-white shadow-sm transition";
    tabSignUpBtn.className = "flex-1 py-2.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 transition";
    signInForm.classList.remove("hidden");
    signUpForm.classList.add("hidden");
  });

  tabSignUpBtn.addEventListener("click", () => {
    tabSignUpBtn.className = "flex-1 py-2.5 rounded-lg text-xs font-extrabold bg-brand-charcoal text-white shadow-sm transition";
    tabSignInBtn.className = "flex-1 py-2.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 transition";
    signUpForm.classList.remove("hidden");
    signInForm.classList.add("hidden");
  });

  function friendlyCodeError(err) {
    const msg = err?.message || "";
    if (/expired or is invalid/i.test(msg)) {
      return "That code doesn't match or has expired. Double-check the code from your email, or request a new code below.";
    }
    return msg || "Something went wrong. Please try again.";
  }

  function attachResend(btn, sendFn, errorEl) {
    if (!btn) return;
    btn.addEventListener("click", async () => {
      clearInlineError(errorEl);
      btn.disabled = true;
      btn.textContent = "Sending...";
      try {
        await sendFn();
        showToast("New code sent \u2014 check your inbox.");
        startResendCooldown(btn, 60);
      } catch (err) {
        showInlineError(errorEl, friendlyCodeError(err));
        btn.disabled = false;
        btn.textContent = "Resend code";
      }
    });
  }

  let signInRecoveryMode = false;
  let recoveryCodeSent = false;
  let signUpCodeSent = false;

  const signInPinWrap = document.getElementById("signInPinWrap");
  const signInOtpRecoveryWrap = document.getElementById("signInOtpRecoveryWrap");
  const signInOtpCodeEntry = document.getElementById("signInOtpCodeEntry");
  const signInSubmitBtn = document.getElementById("signInSubmitBtn");

  document.getElementById("toggleEmailCodeBtn")?.addEventListener("click", () => {
    signInRecoveryMode = true;
    recoveryCodeSent = false;
    signInPinWrap.classList.add("hidden");
    signInOtpRecoveryWrap.classList.remove("hidden");
    signInOtpCodeEntry.classList.add("hidden");
    document.getElementById("unverifiedBox")?.classList.add("hidden");
    clearInlineError(document.getElementById("signInFormError"));
    clearInlineError(document.getElementById("signInOtpError"));
    signInSubmitBtn.textContent = "Send 8-Digit Sign-In Code";
  });

  document.getElementById("backToPinSignInBtn")?.addEventListener("click", () => {
    signInRecoveryMode = false;
    recoveryCodeSent = false;
    signInOtpRecoveryWrap.classList.add("hidden");
    signInPinWrap.classList.remove("hidden");
    document.getElementById("unverifiedBox")?.classList.add("hidden");
    clearInlineError(document.getElementById("signInFormError"));
    clearInlineError(document.getElementById("signInOtpError"));
    signInSubmitBtn.textContent = "Sign In";
  });

  signInForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("signInEmail").value.trim().toLowerCase();
    const formErr = document.getElementById("signInFormError");
    const otpErr = document.getElementById("signInOtpError");
    clearInlineError(formErr);
    clearInlineError(otpErr);
    document.getElementById("unverifiedBox")?.classList.add("hidden");
    signInSubmitBtn.disabled = true;

    try {
      const sb = await ensureSupabase();
      if (!signInRecoveryMode) {
        const pin = document.getElementById("signInPin").value.trim();
        if (!/^\d{4}$/.test(pin)) {
          throw new Error("Please enter your 4-digit numeric PIN.");
        }
        signInSubmitBtn.textContent = "Signing In...";
        const { error } = await sb.auth.signInWithPassword({
          email,
          password: formatPinForAuth(pin)
        });
        if (error) {
          if (/not confirmed/i.test(error.message || "")) {
            document.getElementById("unverifiedBox")?.classList.remove("hidden");
            throw new Error("Please verify your email first \u2014 this account isn't active yet.");
          }
          throw new Error("Incorrect email or PIN. Need an account? Click 'Create Account' above, or click 'Sign in with email code'.");
        }
        showToast("Welcome back!");
      } else if (!recoveryCodeSent) {
        signInSubmitBtn.textContent = "Sending Code...";
        const { error } = await sb.auth.signInWithOtp({
          email,
          options: { shouldCreateUser: false }
        });
        if (error) throw error;
        recoveryCodeSent = true;
        signInOtpCodeEntry.classList.remove("hidden");
        signInSubmitBtn.textContent = "Verify Code and Sign In";
        document.getElementById("signInOtpInput")?.focus();
        showToast(`8-digit code sent to ${email}!`);
      } else {
        const token = document.getElementById("signInOtpInput").value.trim();
        if (!/^\d{8}$/.test(token)) {
          throw new Error("Please enter the 8-digit code from your email.");
        }
        signInSubmitBtn.textContent = "Verifying...";
        const { error } = await sb.auth.verifyOtp({
          email,
          token,
          type: "email"
        });
        if (error) throw error;
        showToast("Signed in! You can set a new PIN anytime in Profile.");
      }
    } catch (err) {
      const message = friendlyCodeError(err);
      if (recoveryCodeSent && signInRecoveryMode) showInlineError(otpErr, message);
      else showInlineError(formErr, message);
      signInSubmitBtn.textContent = !signInRecoveryMode ? "Sign In" : (recoveryCodeSent ? "Verify Code and Sign In" : "Send 8-Digit Sign-In Code");
    } finally {
      signInSubmitBtn.disabled = false;
    }
  });

  attachResend(document.getElementById("resendSignInCodeBtn"), async () => {
    const sb = await ensureSupabase();
    const email = document.getElementById("signInEmail").value.trim().toLowerCase();
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (error) throw error;
  }, document.getElementById("signInOtpError"));

  document.getElementById("resendVerifyCodeBtn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const email = document.getElementById("signInEmail").value.trim().toLowerCase();
    btn.disabled = true;
    try {
      const sb = await ensureSupabase();
      const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
      if (error) throw error;
      signUpCodeSent = true;
      document.getElementById("signUpEmail").value = email;
      document.getElementById("signUpVerifyCodeBox").classList.remove("hidden");
      document.getElementById("signUpSubmitBtn").textContent = "Verify Code and Finish Creating Account";
      document.getElementById("tabSignUpBtn").click();
      document.getElementById("signUpOtpCode")?.focus();
      showToast(`Verification code sent to ${email}!`);
      startResendCooldown(btn, 60);
    } catch (err) {
      showInlineError(document.getElementById("signInFormError"), friendlyCodeError(err));
      btn.disabled = false;
    }
  });

  const signUpSubmitBtn = document.getElementById("signUpSubmitBtn");

  signUpForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    const email = document.getElementById("signUpEmail").value.trim().toLowerCase();
    const alias = document.getElementById("signUpAlias").value.trim();
    const chosenPin = document.getElementById("signUpPin").value.trim();
    const ageOk = document.getElementById("signUpAgeCheck").checked;
    const formErr = document.getElementById("signUpFormError");
    const otpErr = document.getElementById("signUpOtpError");
    clearInlineError(formErr);
    clearInlineError(otpErr);

    if (!ageOk) {
      showInlineError(formErr, "Please confirm age and cohort eligibility.");
      return;
    }
    if (!/^\d{4}$/.test(chosenPin)) {
      showInlineError(formErr, "Please choose a 4-digit numeric PIN (numbers 0-9 only).");
      return;
    }

    signUpSubmitBtn.disabled = true;

    try {
      const sb = await ensureSupabase();
      if (!signUpCodeSent) {
        signUpSubmitBtn.textContent = "Checking Email...";
        const { data: alreadyExists, error: checkErr } = await sb.rpc("check_email_exists", {
          p_email: email
        });
        if (!checkErr && alreadyExists === true) {
          throw new Error("An account with this email already exists. Switch to 'Sign In' (or click 'Sign in with email code').");
        }

        signUpSubmitBtn.textContent = "Sending Verification Code...";
        const { error } = await sb.auth.signInWithOtp({
          email,
          options: {
            shouldCreateUser: true,
            data: {
              public_alias: alias || undefined,
              is_adult_verified: true
            }
          }
        });
        if (error) throw error;
        signUpCodeSent = true;
        document.getElementById("signUpVerifyCodeBox").classList.remove("hidden");
        signUpSubmitBtn.textContent = "Verify Code and Finish Creating Account";
        document.getElementById("signUpOtpCode")?.focus();
        showToast(`8-digit verification code sent to ${email}!`);
      } else {
        const token = document.getElementById("signUpOtpCode").value.trim();
        if (!/^\d{8}$/.test(token)) {
          showInlineError(otpErr, "Please enter the 8-digit code sent to your email.");
          return;
        }
        signUpSubmitBtn.textContent = "Activating Account and PIN...";
        const { error: verifyErr } = await sb.auth.verifyOtp({
          email,
          token,
          type: "email"
        });
        if (verifyErr) {
          showInlineError(otpErr, friendlyCodeError(verifyErr));
          signUpSubmitBtn.textContent = "Verify Code and Finish Creating Account";
          return;
        }

        const { error: pinErr } = await sb.auth.updateUser({
          password: formatPinForAuth(chosenPin)
        });
        if (pinErr) throw pinErr;

        signUpCodeSent = false;
        showToast("Account created and 4-Digit PIN saved! Welcome to Passport Community.");
      }
    } catch (err) {
      showInlineError(formErr, friendlyCodeError(err));
      signUpSubmitBtn.textContent = signUpCodeSent
        ? "Verify Code and Finish Creating Account"
        : "Send Verification Code";
    } finally {
      signUpSubmitBtn.disabled = false;
    }
  });

  attachResend(document.getElementById("resendSignUpCodeBtn"), async () => {
    const sb = await ensureSupabase();
    const email = document.getElementById("signUpEmail").value.trim().toLowerCase();
    const { error } = await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
    if (error) throw error;
  }, document.getElementById("signUpOtpError"));
})();

function formatUsDigits(val) {
  let d = String(val || "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  d = d.slice(0, 10);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
  return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
}

document.getElementById("prefPhone")?.addEventListener("input", debounce((e) => {
  e.target.value = formatUsDigits(e.target.value);
}, 100));

function renderBadgesShowcase(data) {
  const grid = document.getElementById("badgesGrid");
  const counter = document.getElementById("badgesEarnedCount");
  if (!grid) return;

  const meRow = (data?.standings || []).find((s) => s.is_me);
  const pts = Number(meRow?.score ?? 50);
  const sessionsSorted = [...(data?.sessions || [])].sort(
    (a, b) => (a.session_number || 0) - (b.session_number || 0)
  );
  const checkedIn = sessionsSorted.some((s) => s.survey_done || s.checked_in);
  const hasActivity = sessionsSorted.some((s) => s.activity_work_done);
  const hasBonus = Boolean(
    meRow?.has_bonus ||
    Number(meRow?.bonus_points || 0) > 0 ||
    Number(meRow?.admin_bonus_points || 0) > 0 ||
    Number(data?.profile?.bonus_points || 0) > 0 ||
    (Array.isArray(data?.bonus_events) && data.bonus_events.length > 0) ||
    (Array.isArray(data?.points_history) && data.points_history.some((e) => /bonus/i.test(String(e?.type || e?.reason || e?.source || ""))))
  );
  let bestRun = 0;
  let run = 0;
  for (const s of sessionsSorted) {
    if (s.survey_done) {
      run += 1;
      bestRun = Math.max(bestRun, run);
    } else {
      run = 0;
    }
  }

  const catalog = [
    {
      id: "first-checkin",
      code: "01",
      title: "First Stamp",
      tag: "Onboarding",
      desc: "Check in to your first session.",
      unlocked: checkedIn
    },
    {
      id: "century-club",
      code: "100",
      title: "100-Point Visa",
      tag: "Milestone",
      desc: "Reach 100 points in this cohort.",
      unlocked: pts >= 100
    },
    {
      id: "activity-work-pro",
      code: "AS",
      title: "Action Stamp",
      tag: "100\u2013150 pts / wk",
      desc: "Submit Activity (+50 bonus if on time).",
      unlocked: hasActivity
    },
    {
      id: "momentum-3week",
      code: "3W",
      title: "3-Week Streak",
      tag: "Consistency",
      desc: "Check in 3 sessions in a row.",
      unlocked: bestRun >= 3
    },
    {
      id: "weekly-top-executor",
      code: "WK",
      title: "Weekly Stamp",
      tag: "Workshop Spotlight",
      desc: "Top weekly points leader.",
      unlocked: false,
      comingSoon: true
    },
    {
      id: "most-improved",
      code: "2H",
      title: "Most Improved (Weeks 5\u20138)",
      tag: "Comeback Award",
      desc: "Biggest Weeks 5–8 surge.",
      unlocked: false,
      comingSoon: true
    },
    {
      id: "breakout-champion",
      code: "TP",
      title: "Top Performer Stamp",
      tag: "Bonus Award",
      desc: "Earned from facilitator bonus points.",
      unlocked: hasBonus,
      comingSoon: false
    },
    {
      id: "golden-passport",
      code: "GP",
      title: "Golden Passport",
      tag: "Grand Finale",
      desc: "Masterclass finale winner\u2014awarded at the end of the cohort.",
      unlocked: false,
      comingSoon: true
    }
  ];

  const unlockedCount = catalog.filter((b) => b.unlocked).length;
  if (counter) counter.textContent = `${unlockedCount} / ${catalog.length} Stamped`;
  const rrCounter = document.getElementById("rrBadgesCount");
  if (rrCounter) rrCounter.textContent = `${unlockedCount} / ${catalog.length} Stamped`;

  grid.innerHTML = catalog.map((b) => `
    <div class="rounded-2xl border p-4 flex flex-col justify-between transition ${
      b.unlocked
        ? "border-amber-300 bg-amber-50/50 dark:border-amber-700/60 dark:bg-amber-950/20 shadow-sm"
        : "border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 opacity-85"
    }">
      <div>
        <div class="flex items-center justify-between gap-2 mb-3">
          <div class="w-11 h-11 rounded-xl flex items-center justify-center font-extrabold text-xs tracking-wider ${
            b.unlocked
              ? "bg-amber-100 text-amber-900 dark:bg-amber-900/50 dark:text-amber-200"
              : "bg-slate-200/70 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
          }">${escapeHtml(b.code)}</div>
          <span class="text-[10px] font-extrabold uppercase tracking-wide px-2.5 py-1 rounded-full ${
            b.unlocked
              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
              : "bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
          }">${b.unlocked ? "Stamped" : b.tag}</span>
        </div>
        <h3 class="text-sm font-extrabold text-slate-900 dark:text-white">${escapeHtml(b.title)}</h3>
        <p class="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">${escapeHtml(b.desc)}</p>
      </div>
      <div class="mt-4 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 text-[11px] font-semibold ${
        b.unlocked ? "text-amber-700 dark:text-amber-400" : "text-slate-400"
      }">
        ${b.unlocked ? "Stamped in your passport" : b.comingSoon ? "Coming soon" : "Not yet stamped"}
      </div>
    </div>
  `).join("");
}

async function compressImageToBlob(file, maxDim = 256) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error("Image compression failed"))),
        "image/webp",
        0.82
      );
    };
    img.onerror = () => reject(new Error("Could not read image file"));
    img.src = url;
  });
}

function syncSmsStatusBadge() {
  const smsAcc = document.querySelector("[data-accordion-key='sms']");
  const optIn = document.getElementById("prefSmsOptIn");
  const phoneInput = document.getElementById("prefPhone");
  if (!smsAcc || !optIn) return;
  if (!optIn.dataset.smsWired) {
    optIn.dataset.smsWired = "1";
    optIn.addEventListener("change", syncSmsStatusBadge);
  }
  const pill = smsAcc.querySelector(".profile-accordion-header span.rounded-full");
  if (!pill) return;
  const isOn = Boolean(optIn.checked);
  const hasPhone = (phoneInput?.value || "").replace(/\D/g, "").length >= 10;
  if (isOn) {
    pill.textContent = hasPhone ? "SMS On \u2713" : "SMS On";
    pill.className = "text-[11px] font-extrabold px-2.5 py-0.5 rounded-full shrink-0 bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300";
  } else {
    pill.textContent = "SMS Off";
    pill.className = "text-[11px] font-extrabold px-2.5 py-0.5 rounded-full shrink-0 bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400";
  }
}

(function wireBadgesAccordion() {
  const init = () => {
    const btn = document.getElementById("toggleBadgesAccordionBtn");
    const wrap = document.getElementById("badgesGridWrap");
    const chev = document.getElementById("badgesAccordionChev");
    if (!btn || !wrap || btn.dataset.wired) return;
    btn.dataset.wired = "1";
    btn.addEventListener("click", () => {
      const willOpen = wrap.classList.contains("hidden");
      wrap.classList.toggle("hidden", !willOpen);
      btn.setAttribute("aria-expanded", willOpen ? "true" : "false");
      if (chev) chev.textContent = willOpen ? "Hide \u25B2" : "Open \u25BC";
    });
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();

function hideTopNavBadgesButton() {
  document.querySelectorAll('nav button, header button, [data-tab="badges"]').forEach((btn) => {
    const label = (btn.textContent || "").trim().toLowerCase();
    if (btn.getAttribute("data-tab") === "badges" || label === "badges") {
      btn.classList.add("hidden");
    }
  });
}
if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", hideTopNavBadgesButton);
}

function bindLinkedinAutoSave() {
  document.addEventListener("change", async (e) => {
    const el = e.target;
    if (!el || el.id !== "settingsLinkedinInput") return;
    if (typeof supabase === "undefined") return;
    const val = String(el.value || "").trim();
    const { error } = await supabase.rpc("update_my_linkedin_url", { p_linkedin_url: val });
    if (typeof showToast === "function") {
      if (error) showToast(error.message, true);
      else showToast(val ? "LinkedIn URL saved." : "LinkedIn URL cleared.");
    }
  });
}
if (typeof document !== "undefined") bindLinkedinAutoSave();

document.querySelectorAll("header button, nav button").forEach(b => {
  const txt = b.textContent.trim(); if ((txt === "Badges" || txt === "Passport") && b.closest("header")) {
    b.remove();
  }
});

function renderInteractiveMonthCalendar(container, sessions, enrolledTrack) {
  if (!container) return;
  const list = Array.isArray(sessions) ? sessions : [];
  if (!list.length) {
    container.innerHTML = `<div class="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-xs text-slate-500">No sessions scheduled yet.</div>`;
    return;
  }

  let activeDate = new Date();
  const upcoming = list.find(s => new Date(s.starts_at) >= new Date() && s.is_enrolled !== false)
    || list.find(s => new Date(s.starts_at) >= new Date());
  if (upcoming) activeDate = new Date(upcoming.starts_at);
  let viewYear = activeDate.getFullYear();
  let viewMonth = activeDate.getMonth();
  let selectedId = (upcoming || list[0]).id;

  const paint = () => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const monthName = new Date(viewYear, viewMonth, 1).toLocaleString("en-US", { month: "long", year: "numeric" });
    const byDay = new Map();
    list.forEach(s => {
      const d = new Date(s.starts_at);
      if (d.getFullYear() === viewYear && d.getMonth() === viewMonth) {
        const day = d.getDate();
        if (!byDay.has(day)) byDay.set(day, []);
        byDay.get(day).push(s);
      }
    });

    const sel = list.find(s => s.id === selectedId) || list[0];
    const selDate = new Date(sel.starts_at);
    const now = new Date();
    const isPast = new Date(sel.ends_at || sel.starts_at) < now;
    const isEnrolled = sel.is_enrolled !== undefined
      ? Boolean(sel.is_enrolled)
      : (!enrolledTrack || !sel.track_label || sel.track_label === enrolledTrack);

    const statusLabel = isPast ? "Past" : (sel.force_active ? "Live" : (isEnrolled ? "Upcoming" : "Open"));
    const statusCls = isPast
      ? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
      : (sel.force_active
        ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
        : (isEnrolled
          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
          : "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300"));

    const dateStr = selDate.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
    const hasRealTime = !(selDate.getHours() === 0 && selDate.getMinutes() === 0);
    const timeStr = hasRealTime ? ` • ${selDate.toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit", timeZoneName: "short" })}` : "";

    let cells = "";
    for (let i = 0; i < firstDay; i++) cells += `<div class="h-12 rounded-xl"></div>`;
    for (let d = 1; d <= daysInMonth; d++) {
      const items = byDay.get(d) || [];
      const enrolledItem = items.find(x => x.is_enrolled !== false);
      const anyItem = enrolledItem || items[0];
      const hasSel = enrolledItem && items.some(x => x.id === selectedId);
      const isToday = (now.getFullYear() === viewYear && now.getMonth() === viewMonth && now.getDate() === d);

      if (!items.length) {
        cells += `<div class="h-12 w-full rounded-xl flex items-center justify-center text-xs font-bold opacity-35 ${isToday ? "border border-amber-500 text-amber-700 opacity-100" : "text-slate-700 dark:text-slate-300"}">${d}</div>`;
      } else if (enrolledItem) {
        const dotColor = hasSel ? "bg-amber-400" : (new Date(enrolledItem.ends_at || enrolledItem.starts_at) < now ? "bg-slate-400" : "bg-amber-600");
        cells += `<button type="button" data-cal-sid="${enrolledItem.id}" title="${enrolledItem.title || "Session"} (${enrolledItem.track_label || ""})"
          class="h-12 w-full rounded-xl flex flex-col items-center justify-center text-xs font-bold cursor-pointer transition hover:bg-amber-50 dark:hover:bg-amber-950/40 ${hasSel ? "bg-brand-charcoal text-white shadow-sm" : (isToday ? "border border-amber-500 text-amber-700 dark:text-amber-300" : "text-slate-700 dark:text-slate-300")}">
          <span>${d}</span>
          <span class="w-1.5 h-1.5 rounded-full mt-1 ${dotColor}"></span>
        </button>`;
      } else {
        cells += `<a href="https://foundersfirstcdc.org/passport-community" target="_blank" rel="noopener" title="Sign up for ${anyItem.track_label || "Masterclass"}: ${anyItem.title || ""}"
          class="h-12 w-full rounded-xl flex flex-col items-center justify-center text-xs font-bold cursor-pointer transition hover:bg-sky-50 dark:hover:bg-sky-950/40 ${isToday ? "border border-amber-500 text-amber-700 dark:text-amber-300" : "text-slate-600 dark:text-slate-400"}">
          <span>${d}</span>
          <span class="w-1.5 h-1.5 rounded-full mt-1 bg-sky-500"></span>
        </a>`;
      }
    }

    const actionHtml = (!isEnrolled && !isPast)
      ? `<a href="https://foundersfirstcdc.org/passport-community" target="_blank" rel="noopener" class="block w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold text-center transition">Sign Up Here</a>`
      : (sel.zoom_join_url && !isPast && (sel.force_active || now >= new Date(selDate.getTime() - 15 * 60000))
        ? `<a href="${sel.zoom_join_url}" target="_blank" rel="noopener" class="block w-full py-2.5 rounded-xl bg-brand-charcoal dark:bg-amber-600 text-white text-xs font-extrabold text-center transition">Join Zoom</a>`
        : `<div class="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-bold text-center">${isPast ? "Session completed" : "Opens 15 minutes early."}</div>`);

    container.innerHTML = `
      <div class="w-full flex flex-col lg:flex-row gap-4 items-stretch">
        <div class="flex-1 min-w-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div class="flex items-center justify-between gap-3 mb-4">
            <h4 class="text-base font-extrabold text-slate-900 dark:text-white">${monthName}</h4>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" id="calTodayBtn" class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-bold hover:bg-slate-50 dark:hover:bg-slate-800">Today</button>
              <button type="button" id="calPrevMonth" aria-label="Previous month" class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800">&larr;</button>
              <button type="button" id="calNextMonth" aria-label="Next month" class="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800">&rarr;</button>
            </div>
          </div>
          <div class="grid grid-cols-7 gap-1 text-center text-[11px] font-bold text-slate-400 mb-2">
            <span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span>
          </div>
          <div class="grid grid-cols-7 gap-1">${cells}</div>
          <div class="flex flex-wrap items-center gap-4 mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
            <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-amber-600"></span>Enrolled</span>
            <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-slate-400"></span>Past</span>
            <span class="inline-flex items-center gap-1.5"><span class="w-2 h-2 rounded-full bg-sky-500"></span>Sign up</span>
          </div>
        </div>
        <div class="w-full lg:w-80 shrink-0 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4">
          <div>
            <div class="flex items-center justify-between gap-2 mb-3">
              <span class="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">Selected Session</span>
              <span class="text-[10px] font-extrabold px-2.5 py-0.5 rounded-full ${statusCls}">${statusLabel}</span>
            </div>
            <h4 class="text-base font-extrabold leading-snug text-slate-900 dark:text-white">${sel.title || "Session"}</h4>
            <p class="text-xs text-slate-500 dark:text-slate-400 mt-1.5">${dateStr}${timeStr}</p>
            <p class="text-xs font-semibold text-amber-700 dark:text-amber-400 mt-2">${sel.track_label || ""}</p>
          </div>
          ${actionHtml}
        </div>
      </div>`;

    container.querySelector("#calTodayBtn")?.addEventListener("click", () => {
      const t = new Date(); viewYear = t.getFullYear(); viewMonth = t.getMonth(); paint();
    });
    container.querySelector("#calPrevMonth")?.addEventListener("click", () => {
      viewMonth--; if (viewMonth < 0) { viewMonth = 11; viewYear--; } paint();
    });
    container.querySelector("#calNextMonth")?.addEventListener("click", () => {
      viewMonth++; if (viewMonth > 11) { viewMonth = 0; viewYear++; } paint();
    });
    container.querySelectorAll("[data-cal-sid]").forEach(b => {
      b.addEventListener("click", () => { selectedId = b.getAttribute("data-cal-sid"); paint(); });
    });
  };
  paint();
}

(function autoMountProfileCalendar() {
  const tryMount = async () => {
    const mount = document.getElementById("interactiveProfileCalendarMount");
    if (!mount || mount.dataset.mounted === "1") return;
    if (typeof renderInteractiveMonthCalendar !== "function") return;
    mount.dataset.mounted = "1";

    let sessList = [];
    try {
      if (typeof supabase !== "undefined" && supabase?.rpc) {
        const { data } = await supabase.rpc("get_member_calendar_sessions");
        if (Array.isArray(data) && data.length) sessList = data;
      }
    } catch (_) {}

    if (!sessList.length) {
      const d = window.__lastDashboardData;
      sessList = (d?.all_sessions?.length ? d.all_sessions : d?.sessions) || [];
    }

    const gridWrap = mount.closest(".grid") || mount.parentElement?.parentElement;
    if (gridWrap) {
      gridWrap.style.display = "block";
      gridWrap.style.width = "100%";
      gridWrap.innerHTML = `<div id="interactiveProfileCalendarFull" style="width:100%"></div>`;
      renderInteractiveMonthCalendar(
        document.getElementById("interactiveProfileCalendarFull"),
        sessList,
        window.__lastDashboardData?.active_track || ""
      );
    } else {
      renderInteractiveMonthCalendar(mount, sessList, window.__lastDashboardData?.active_track || "");
    }
  };

  const obs = new MutationObserver(tryMount);
  obs.observe(document.body, { childList: true, subtree: true });
  setTimeout(tryMount, 250);
})();

(function wireStartHereAndCompactDirectory() {
  const openBtn = document.getElementById("openStartHereBtn");
  const modal = document.getElementById("startHereModal");
  const closeBtn = document.getElementById("closeStartHereBtn");
  const doneBtn = document.getElementById("doneStartHereBtn");
  const rulesBtn = document.getElementById("startHereOpenRulesBtn");

  if (openBtn && modal && !openBtn.dataset.wired) {
    openBtn.dataset.wired = "1";
    openBtn.addEventListener("click", () => modal.classList.remove("hidden"));
    closeBtn?.addEventListener("click", () => modal.classList.add("hidden"));
    doneBtn?.addEventListener("click", () => modal.classList.add("hidden"));
    rulesBtn?.addEventListener("click", () => {
      modal.classList.add("hidden");
      document.getElementById("openProgramRulesBtn")?.click();
    });
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.classList.add("hidden");
    });
  }

  const MAX_VISIBLE = 8;
  const applyDirectoryCollapse = () => {
    const home = document.getElementById("homeContainer");
    if (!home) return;
    const grids = home.querySelectorAll(".grid");
    grids.forEach((grid) => {
      const cards = Array.from(grid.children);
      if (cards.length <= MAX_VISIBLE) return;
      if (grid.dataset.collapseWired === "1") return;
      grid.dataset.collapseWired = "1";
      let expanded = false;

      const btnWrap = document.createElement("div");
      btnWrap.className = "mt-3 text-center";
      const toggle = document.createElement("button");
      toggle.type = "button";
      toggle.className = "px-4 py-1.5 rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition";
      btnWrap.appendChild(toggle);
      grid.insertAdjacentElement("afterend", btnWrap);

      const sync = () => {
        cards.forEach((c, idx) => c.classList.toggle("hidden", !expanded && idx >= MAX_VISIBLE));
        if (!expanded) {
          grid.style.webkitMaskImage = "linear-gradient(to bottom, rgba(0,0,0,1) 48%, rgba(0,0,0,0) 100%)";
          grid.style.maskImage = "linear-gradient(to bottom, rgba(0,0,0,1) 48%, rgba(0,0,0,0) 100%)";
          btnWrap.style.marginTop = "-1.5rem";
          btnWrap.style.position = "relative";
          btnWrap.style.zIndex = "10";
        } else {
          grid.style.webkitMaskImage = "";
          grid.style.maskImage = "";
          btnWrap.style.marginTop = "";
          btnWrap.style.position = "";
          btnWrap.style.zIndex = "";
        }
        toggle.textContent = expanded ? "Show Less" : `Show All (${cards.length})`;
      };
      toggle.addEventListener("click", () => { expanded = !expanded; sync(); });
      sync();
    });
  };

  const obs = new MutationObserver(applyDirectoryCollapse);
  obs.observe(document.body, { childList: true, subtree: true });
  setTimeout(applyDirectoryCollapse, 400);
})();

(function applyHomeUxPolish() {
  const localTz = (() => {
    try {
      const part = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", timeZoneName: "short" })
        .formatToParts(new Date())
        .find(p => p.type === "timeZoneName");
      return part ? part.value : "";
    } catch (_) { return ""; }
  })();

  const syncHomePolish = () => {
    // 1. Standardize the sub-bar "Next:" timestamp to local timezone so it matches the Home card
    const nextEl = document.getElementById("statNextClass");
    const data = window.__lastDashboardData;
    const nextStart = data?.next_session?.starts_at;
    if (nextEl && nextStart) {
      const d = new Date(nextStart);
      if (!isNaN(d.getTime())) {
        const formatted = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })
          + " • "
          + d.toLocaleTimeString("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" })
          + (localTz ? ` ${localTz}` : "");
        if (nextEl.textContent !== formatted) nextEl.textContent = formatted;
      }
    }

    // 2. Append local timezone label to the Upcoming card date & add the 3-step action hint
    const home = document.getElementById("homeContainer");
    if (!home) return;
    home.querySelectorAll("div, p, span").forEach(el => {
      if (localTz && el.children.length === 0) {
        const t = el.textContent.trim();
        if (/^[A-Z][a-z]{2},\s+[A-Z][a-z]{2}\s+\d{1,2},\s+20\d{2}\s*[·•]\s*\d{1,2}:\d{2}\s*(AM|PM)$/.test(t)) {
          el.textContent = `${t} ${localTz}`;
        }
      }
    });

    if (!document.getElementById("homeActionLoopHint")) {
      const openMcBtn = Array.from(home.querySelectorAll("button, a"))
        .find(b => b.textContent.trim() === "Open Masterclass");
      const card = openMcBtn?.closest(".rounded-2xl, .border") || home.firstElementChild;
      const titleEl = card?.querySelector("h2, h3, h4");
      if (titleEl && !titleEl.parentElement.querySelector("#homeActionLoopHint")) {
        const hint = document.createElement("p");
        hint.id = "homeActionLoopHint";
        hint.className = "text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-1.5";
        hint.textContent = "1. Attend  →  2. Survey (+100)  →  3. Activity (+100)";
        titleEl.insertAdjacentElement("afterend", hint);
      }
    }
  };

  const obs = new MutationObserver(syncHomePolish);
  obs.observe(document.body, { childList: true, subtree: true });
  setTimeout(syncHomePolish, 300);
  setTimeout(syncHomePolish, 1000);
})();

(function applyOrderingRanksAndHomeNavFix() {
  const numOf = (el) => {
    const m = (el.textContent || "").match(/Masterclass\s+(\d+)/i);
    return m ? parseInt(m[1], 10) : 999;
  };

  const toOrdinal = (n) => {
    const v = n % 100;
    if (v >= 11 && v <= 13) return `${n}th`;
    const r = n % 10;
    if (r === 1) return `${n}st`;
    if (r === 2) return `${n}nd`;
    if (r === 3) return `${n}rd`;
    return `${n}th`;
  };

  const sync = () => {
    // 1. Sort Masterclass 1-15 pill tabs numerically ascending
    const lb = document.getElementById("leaderboardContainer");
    if (lb) {
      lb.querySelectorAll("div").forEach((wrap) => {
        const btns = Array.from(wrap.children).filter(
          (c) => c.tagName === "BUTTON" && /Masterclass\s+\d+/i.test(c.textContent || "")
        );
        if (btns.length >= 3) {
          const sorted = [...btns].sort((a, b) => numOf(a) - numOf(b));
          const alreadyOrdered = btns.every((b, idx) => b === sorted[idx]);
          if (!alreadyOrdered) {
            sorted.forEach((b) => wrap.appendChild(b));
          }
        }
      });

      // 2. Standardize any remaining "#4", "#5", etc. rank labels to "4th", "5th"
      lb.querySelectorAll("span, div").forEach((el) => {
        if (el.children.length > 0) return;
        const txt = (el.textContent || "").trim();
        const m = txt.match(/^#(\d+)$/);
        if (m) el.textContent = toOrdinal(parseInt(m[1], 10));
      });
    }

    // 3. Ensure "Open Masterclass" & "Open Leaderboard" buttons on Home always switch tabs
    const home = document.getElementById("homeContainer");
    if (home) {
      home.querySelectorAll("button, a").forEach((btn) => {
        if (btn.dataset.homeNavFixed === "1") return;
        const label = (btn.textContent || "").trim();
        if (label === "Open Masterclass") {
          btn.dataset.homeNavFixed = "1";
          btn.addEventListener("click", (e) => {
            e.preventDefault();
            document.querySelector('[data-nav="sessions"], [data-nav="masterclass"], [data-tab="sessions"]')?.click();
          });
        } else if (label === "Open Leaderboard") {
          btn.dataset.homeNavFixed = "1";
          btn.addEventListener("click", (e) => {
            e.preventDefault();
            document.querySelector('[data-nav="leaderboard"], [data-tab="leaderboard"]')?.click();
          });
        }
      });
    }
  };

  const obs = new MutationObserver(sync);
  obs.observe(document.body, { childList: true, subtree: true });
  setTimeout(sync, 250);
  setTimeout(sync, 900);
})();

document.getElementById("signUpAlias")?.addEventListener("input", (e) => {
  const c = document.getElementById("signUpAliasCounter");
  if (c) c.textContent = `${e.target.value.length} / 60`;
});

/* === LIVE POLL REALTIME POPUP (Mentimeter-style, Supabase Free Tier) === */
let _livePollChannel = null;
let _currentUserIdForPoll = null;

let _activeLivePoll = null;
let _hasVotedPollIds = new Set(JSON.parse(localStorage.getItem("lp_voted_ids") || "[]"));
function _saveVotedPollId(id) {
  if (!id) return;
  _hasVotedPollIds.add(id);
  try { localStorage.setItem("lp_voted_ids", JSON.stringify([..._hasVotedPollIds])); } catch (_) {}
}

function syncMemberLivePollPill(sb, poll, voted = false) {
  _activeLivePoll = poll || null;
  if (poll?.id && voted) _saveVotedPollId(poll.id);
  const btn = document.getElementById("livePollHeaderBtn");
  const dot = document.getElementById("livePollHeaderDot");
  const lbl = document.getElementById("livePollHeaderLabel");
  if (!btn || !dot || !lbl) return;
  if (!poll?.id) {
    btn.classList.add("hidden");
    btn.classList.remove("inline-flex", "ring-1", "ring-amber-300");
    return;
  }
  const hasVoted = _hasVotedPollIds.has(poll.id);
  btn.classList.remove("hidden");
  if (hasVoted) {
    btn.className = "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 hover:bg-emerald-100 text-[11px] font-extrabold text-emerald-800 dark:text-emerald-300 transition";
    dot.className = "w-1.5 h-1.5 rounded-full bg-emerald-500";
    lbl.textContent = "Voted";
  } else {
    btn.className = "inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/60 hover:bg-amber-100 text-[11px] font-extrabold text-amber-800 dark:text-amber-300 ring-1 ring-amber-300 transition";
    dot.className = "w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse";
    lbl.textContent = "Live Poll";
  }
  btn.onclick = () => {
    if (_activeLivePoll?.id) showLivePollVoteModal(sb, _activeLivePoll);
  };
}
function syncAdminLivePollIndicator(isOpen) {
  const btn = document.getElementById("adminLivePollBtn");
  const dot = document.getElementById("adminLivePollDot");
  if (!btn || !dot) return;
  if (isOpen) {
    dot.classList.remove("hidden");
    btn.classList.add("ring-2", "ring-amber-300", "shadow-lg");
  } else {
    dot.classList.add("hidden");
    btn.classList.remove("ring-2", "ring-amber-300", "shadow-lg");
  }
}
async function initLivePollRealtime(sb) {
  // 30-second fallback sync in case Realtime WebSocket goes idle
  if (!window.__lpFallbackInterval) {
    window.__lpFallbackInterval = setInterval(async () => {
      try {
        const { data: op } = await sb.rpc("get_open_live_poll");
        syncAdminLivePollIndicator(!!op?.id);
        syncMemberLivePollPill(sb, op?.id ? op : null, false);
      } catch (_) {}
    }, 30000);
  }
  if (_livePollChannel) return;
  try {
    const { data: { user } } = await sb.auth.getUser();
    _currentUserIdForPoll = user?.id || null;
    if (!_currentUserIdForPoll) return;

    // 1. Check if a poll is already open right now
    const { data: openPoll } = await sb.rpc("get_open_live_poll");
    syncAdminLivePollIndicator(!!openPoll?.id);
      syncMemberLivePollPill(sb, openPoll?.id ? openPoll : null, false);
      if (openPoll?.id) showLivePollVoteModal(sb, openPoll);

    // 2. Listen for newly opened or closed polls in real time
    _livePollChannel = sb.channel("passport-live-polls")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "live_polls" }, (payload) => {
        syncAdminLivePollIndicator(true);
        syncMemberLivePollPill(sb, payload.new, false);
        if (payload.new?.status === "open") showLivePollVoteModal(sb, payload.new);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "live_polls" }, (payload) => {
        if (payload.new?.status === "closed") {
          if (payload.new?.status === "closed") syncAdminLivePollIndicator(false);
        if (payload.new?.status === "closed") syncMemberLivePollPill(sb, null, false);
        const modal = document.getElementById("livePollVoteModal");
          if (modal) modal.classList.add("hidden");
          if (typeof showToast === "function") showToast("Live poll closed! Check Zoom for the winner.");
        }
      })
      .subscribe();
  } catch (e) {
    console.warn("Live poll realtime init skipped:", e);
  }
}

async function showLivePollVoteModal(sb, poll) {
  let modal = document.getElementById("livePollVoteModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "livePollVoteModal";
    modal.className = "fixed inset-0 z-50 bg-slate-950/75 flex items-end sm:items-center justify-center p-0 sm:p-4";
    modal.innerHTML = `
      <div class="bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[calc(100dvh-1rem)] overflow-y-auto p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
        <div class="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <span class="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
              <span class="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span> Live Poll
            </span>
            <h3 id="lpModalTitle" class="text-base sm:text-lg font-extrabold mt-1.5"></h3>
            <p class="text-xs text-slate-600 dark:text-slate-400">Winner earns +${Number(poll.bonus_points || 200)} bonus pts &amp; Badge.</p>
          </div>
          <button type="button" id="closeLpModalBtn" class="text-slate-400 text-2xl font-bold leading-none">&times;</button>
        </div>
        <div id="lpCandidatesGrid" class="grid grid-cols-1 sm:grid-cols-2 gap-2.5"></div>
        <p id="lpStatusMsg" class="hidden text-xs font-bold text-center text-emerald-700 dark:text-emerald-400 py-2"></p>
      </div>
    `;
    document.body.appendChild(modal);
    document.getElementById("closeLpModalBtn").onclick = () => modal.classList.add("hidden");
  }

  document.getElementById("lpModalTitle").textContent = poll.title || "Most Helpful at Today's Session";
  const grid = document.getElementById("lpCandidatesGrid");
  const statusMsg = document.getElementById("lpStatusMsg");
  statusMsg.classList.add("hidden");
  if (_hasVotedPollIds.has(poll.id)) {
    grid.classList.add("hidden");
    const statusEl = modal.querySelector("#lpVoteStatus") || modal.querySelector(".text-emerald-400, .text-emerald-600");
    if (statusEl) {
      statusEl.textContent = "Vote locked in! This poll is still live — watch the Zoom screen for results.";
      statusEl.classList.remove("hidden");
    } else {
      grid.classList.remove("hidden");
      grid.innerHTML = `<p class="text-sm font-bold text-emerald-500 col-span-full text-center py-4">Vote locked in! This poll is still live — watch the Zoom screen for results.</p>`;
    }
    modal.classList.remove("hidden");
    return;
  }

  grid.classList.remove("hidden");
  grid.innerHTML = `<p class="text-xs text-slate-500 col-span-full">Loading cohort members...</p>`;
  modal.classList.remove("hidden");

  // Load candidate list from profiles (excludes self)
  const { data: candidatesRaw } = await sb.rpc("get_live_poll_candidates", { p_poll_id: poll.id });
  const candidates = Array.isArray(candidatesRaw) ? candidatesRaw : [];
  if (!candidates.length) {
    grid.innerHTML = `<p class="text-xs text-slate-500 col-span-full">No other members available to vote for right now.</p>`;
    return;
  }

  grid.innerHTML = candidates.map((m) => {
    const label = m.company_alias || "Member";
    const avatar = m.avatar_url || `https://api.dicebear.com/9.x/initials/svg?seed=${encodeURIComponent(label)}`;
    return `
      <button type="button" data-nominee-id="${m.id}"
        class="lp-vote-btn flex items-center gap-3 p-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 hover:bg-amber-50/50 dark:hover:bg-amber-950/30 text-left transition">
        <img src="${avatar}" alt="${label}" class="w-9 h-9 rounded-full object-cover bg-slate-100 shrink-0" />
        <span class="text-xs font-extrabold truncate">${label}</span>
      </button>
    `;
  }).join("");

  grid.querySelectorAll(".lp-vote-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const nomineeId = btn.dataset.nomineeId;
      grid.querySelectorAll(".lp-vote-btn").forEach((b) => (b.disabled = true));
      const { error } = await sb.rpc("cast_live_poll_vote", {
        p_poll_id: poll.id,
        p_nominee_user_id: nomineeId
      });
      if (error) {
        if (typeof showToast === "function") showToast(error.message || "Could not submit vote.", true);
        grid.querySelectorAll(".lp-vote-btn").forEach((b) => (b.disabled = false));
        return;
      }
      grid.classList.add("hidden");
      statusMsg.textContent = "Vote locked in! Watch the Zoom screen for live results."; syncMemberLivePollPill(sb, poll, true); const _noop = "'";
      statusMsg.classList.remove("hidden");
    });
  });
}

/* === WCAG 2.2 AA: Modal Focus Management & Restoration === */
(function initWcagModalFocus() {
  const MODAL_IDS = [
    "surveyModal",
    "surveyMethodologyModal",
    "activityWorkModal",
    "programRulesModal",
    "startHereModal"
  ];
  let lastTrigger = null;

  function getFocusable(container) {
    return Array.from(
      container.querySelectorAll(
        'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )
    ).filter((el) => el.offsetParent !== null || el.classList.contains("sr-only"));
  }

  const observer = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (m.type !== "attributes" || m.attributeName !== "class") continue;
      const modal = m.target;
      const isHidden = modal.classList.contains("hidden");
      if (!isHidden) {
        if (document.activeElement && !modal.contains(document.activeElement)) {
          lastTrigger = document.activeElement;
        }
        const focusables = getFocusable(modal);
        if (focusables.length > 0) {
          requestAnimationFrame(() => focusables[0].focus());
        }
      } else if (lastTrigger && typeof lastTrigger.focus === "function") {
        const toRestore = lastTrigger;
        lastTrigger = null;
        requestAnimationFrame(() => toRestore.focus());
      }
    }
  });

  MODAL_IDS.forEach((id) => {
    const el = document.getElementById(id);
    if (el) observer.observe(el, { attributes: true, attributeFilter: ["class"] });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Tab") return;
    const openModal = MODAL_IDS.map((id) => document.getElementById(id)).find(
      (el) => el && !el.classList.contains("hidden")
    );
    if (!openModal) return;
    const focusables = getFocusable(openModal);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  });
})();