import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  getSessionWindow,
  getSessionWindowFromServer,
  formatShortDatePT,
  formatSessionStartPT,
  programTzAbbreviation
} from "./session-window.js";

const SUPABASE_URL = "https://fswpydvpmymyfwehzjqp.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_mDpYRihDcJ9keIYhTObjvw_ABM2DjTp";

const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
});

let dashboardState = null;
let adminShowAll = false;
let adminTrackFilter = "ALL";
let knowledgeEntries = [];

function getUserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "America/Los_Angeles";
  } catch (e) {
    return "America/Los_Angeles";
  }
}

// SuccessWork due label in program time (America/Los_Angeles), e.g.
// "Due Mon, Jan 18 at 9:00 PM PST". The due instant is the day before
// the next session starts, at 9:00 PM PT (or 6 days after this session
// starts when there is no next session). The server still owns the
// on-time determination in submit_successwork_entry; this is display only.
function getSuccessWorkDueLabel(session) {
  const baseDate = session.next_starts_at
    ? new Date(new Date(session.next_starts_at).getTime() - 24 * 60 * 60 * 1000)
    : new Date(new Date(session.starts_at).getTime() + 6 * 24 * 60 * 60 * 1000);
  const datePart = formatShortDatePT(baseDate);
  const tzAbbr = programTzAbbreviation(baseDate);
  return `Due ${datePart} at 9:00 PM ${tzAbbr}`;
}

// The program's SMS sender number shown in the settings instructions.
// Never pre-fill the member's own phone field with this number (item 12).
const PROGRAM_SMS_DIGITS = "5044086299";

// --- Session availability windows (item 1, revised Dec 6, 2026) ---
// The server computes each session's exact window and sends it in the
// dashboard payload (window_opens_at / window_closes_at) — it is the
// single source of truth, because the client only receives its own
// track's sessions and cannot see the next masterclass start that caps
// the window. The local computation below is only a fallback for
// payloads that predate the window fields (close = last session start
// + 7 days, uncapped).
function getSessionWindowFor(s) {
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

// --- Inline errors (item 18): errors that need the member to act appear
// next to the relevant field. Toasts are for confirmations only.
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

// 60-second resend cooldown with a countdown label (item 6).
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
  toast.textContent = message;
  toast.className = `fixed top-20 left-4 right-4 sm:left-auto sm:right-4 z-50 sm:max-w-sm text-sm px-4 py-3 rounded-xl shadow-lg border transition-all ${
    isError ? "bg-red-900 text-white border-red-700" : "bg-brand-charcoal dark:bg-slate-800 text-white border-slate-700"
  }`;
  toast.classList.remove("hidden");
  setTimeout(() => toast.classList.add("hidden"), 4500);
}

async function loadPublicLeaderboard() {
  const container = document.getElementById("publicLeaderboardList");
  const { data, error } = await supabase
    .from("public_leaderboard_enriched")
    .select("alias, track_label, score, rank, is_checked_in_live, avatar_url, logo_url, company_name")
    .eq("track_label", "Masterclass 5")
    .order("rank", { ascending: true })
    .limit(25);

  if (error || !data || !data.length) {
    container.innerHTML = `<p class="text-xs text-slate-500 py-4">No cohort standings posted yet.</p>`;
    return;
  }

  container.innerHTML = data.map(row => `
    <div class="py-3 flex items-center justify-between gap-2">
      <div class="flex items-center gap-2.5 min-w-0">
        <span class="text-xs font-extrabold text-slate-400 w-6 shrink-0">#${Number(row.rank)}</span>
        <span class="text-sm font-bold truncate">${escapeHtml(row.alias)}</span>
        ${row.is_checked_in_live
          ? `<span class="inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full shrink-0"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>Checked In</span>`
          : ""
        }
      </div>
      <span class="text-xs font-extrabold tabular-nums shrink-0">${Number(row.score).toLocaleString()} pts</span>
    </div>
  `).join("");
}

document.addEventListener("DOMContentLoaded", () => {
  setupTabsAndModals();
  setupKnowledgeChatWidget();
  wireModalDismiss(document.getElementById("surveyModal"));
  wireModalDismiss(document.getElementById("successWorkModal"));

  document.getElementById("logoutBtn").addEventListener("click", async () => {
    await supabase.auth.signOut();
    window.location.reload();
  });

  document.getElementById("smsPrefsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const optedIn = document.getElementById("prefSmsOptIn").checked;
    const phone = document.getElementById("prefPhone").value.replace(/\D/g, "");
    const carrier = document.getElementById("prefCarrier")?.value || "direct";
    const smsErr = document.getElementById("smsPrefsError");

    if (optedIn && (phone.length < 10 || !carrier)) {
      showInlineError(smsErr, "Please enter your own 10-digit mobile number and select your wireless carrier.");
      return;
    }
    clearInlineError(smsErr);

    const { error } = await supabase.rpc("update_sms_preferences", {
      p_sms_opt_in: optedIn,
      p_phone_number: phone,
      p_carrier: carrier
    });
    if (error) {
      showInlineError(smsErr, error.message);
    } else {
      showToast("SMS preferences saved!");
      switchMainView("sessions", dashboardState);
    }
  });

  supabase.auth.onAuthStateChange(async (_event, session) => {
    if (session?.user) {
      await loadAuthenticatedDashboard();
    } else {
      await loadPublicLeaderboard();
    }
  });
});

async function handleLiveCheckIn(sessionId, silent = false) {
  const { error } = await supabase.rpc("live_workshop_checkin", {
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

async function loadAuthenticatedDashboard() {
  const { data, error } = await supabase.rpc("get_member_dashboard");
  if (error || !data) {
    showToast(error?.message || "Unable to load dashboard.", true);
    return;
  }

  dashboardState = data;
  document.getElementById("authView").classList.add("hidden");
  document.getElementById("dashboardView").classList.remove("hidden");
  document.getElementById("sessionsPanel")?.classList.remove("hidden");

  const standings = data.standings || [];
  try {
    const { data: enriched } = await supabase
      .from("public_leaderboard_enriched")
      .select("alias, avatar_url, logo_url, company_name");
    if (enriched && enriched.length) {
      const byAlias = new Map(enriched.map(r => [r.alias, r]));
      standings.forEach(row => {
        const extra = byAlias.get(row.alias);
        if (extra) {
          row.avatar_url = extra.avatar_url;
          row.logo_url = extra.logo_url;
          row.company_name = extra.company_name;
        }
      });
    }
  } catch (_e) {}
  const me = standings.find(s => s.is_me);
  const myScore = me ? Number(me.score) : 50;
  const myRank = me ? `#${me.rank} of ${standings.length}` : "—";

  document.getElementById("navPointsBadge").textContent = `${myScore} pts`;
  document.getElementById("navAliasBadge").textContent = `@${data.alias}`;
  // Only reveal the header stats once the real values are in — the
  // initial "—" placeholders must never flash as "0 pts" (item 11).
  document.getElementById("navUserControls").classList.remove("hidden");
  document.getElementById("heroTrackLabel").textContent = data.active_track;
  document.getElementById("dashWelcomeTitle").textContent = `Welcome, ${data.alias}`;
  document.getElementById("statCurrentRank").textContent = myRank;
  document.getElementById("statTotalPoints").textContent = myScore;

  document.getElementById("prefSmsOptIn").checked = Boolean(data.sms_opt_in);
  // Never pre-fill the member's phone field with the program's SMS
  // number: a stored program number is not the member's number. Blank
  // means "no phone on file" — the member enters their own (item 12).
  const storedPhoneDigits = String(data.phone_number || "").replace(/\D/g, "");
  document.getElementById("prefPhone").value =
    storedPhoneDigits && storedPhoneDigits !== PROGRAM_SMS_DIGITS ? data.phone_number : "";
  if (document.getElementById("prefCarrier")) document.getElementById("prefCarrier").value = data.carrier || "";


  const zoomBtn = document.getElementById("heroZoomBtn");
  const isClosed = Boolean(data.is_track_locked && !data.is_admin);
  zoomBtn.classList.remove("hidden");

  if (isClosed || !data.next_session?.zoom_join_url) {
    zoomBtn.removeAttribute("href");
    zoomBtn.setAttribute("aria-disabled", "true");
    zoomBtn.onclick = null;
    zoomBtn.className = "inline-flex items-center justify-center gap-2 bg-slate-200 dark:bg-slate-800 text-slate-500 font-bold text-sm px-6 py-3.5 rounded-xl cursor-not-allowed";
    zoomBtn.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-slate-400"></span><span>Zoom Link Pending</span>`;
    document.getElementById("statNextClass").textContent = data.next_session?.starts_at
      ? formatSessionStartPT(data.next_session.starts_at)
      : `${data.active_track} Concluded`;
  } else {
    zoomBtn.href = data.next_session.zoom_join_url;
    zoomBtn.removeAttribute("aria-disabled");
    zoomBtn.onclick = () => {
      if (data.live_session && !data.live_session.checked_in) {
        handleLiveCheckIn(data.live_session.id, true);
      }
    };
    zoomBtn.className = "inline-flex items-center justify-center gap-2.5 bg-brand-charcoal dark:bg-amber-600 hover:bg-slate-800 text-white font-extrabold text-sm px-6 py-3.5 rounded-xl shadow-sm transition";
    zoomBtn.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span><span>Join Zoom Session</span>`;
    document.getElementById("statNextClass").textContent = formatSessionStartPT(data.next_session.starts_at);
  }

  setupAdminControls(data);
  renderMemberMessages(data.messages || []);
  renderLiveWorkshopBanner(data.live_session, data.sessions || []);
  const sessionsToRender = adminShowAll && data.is_admin ? getFilteredAdminSessions(data) : (data.sessions || []);
  renderSessions(sessionsToRender);
  renderLeaderboard(standings, data.active_track, Boolean(data.is_track_locked));
  renderBadgesShowcase(data);
}

function renderMemberMessages(messages) {
  const settingsPanel = document.getElementById("settingsPanel");
  if (!settingsPanel) return;

  let inbox = document.getElementById("memberMessagesInbox");
  if (!inbox) {
    inbox = document.createElement("div");
    inbox.id = "memberMessagesInbox";
    settingsPanel.insertBefore(inbox, settingsPanel.firstChild);
  }

  if (!messages.length) {
    inbox.className = "mb-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5";
    inbox.innerHTML = `<h3 class="text-sm font-extrabold">Program Messages</h3><p class="text-xs text-slate-500 mt-1">No direct messages from program coordinators yet.</p>`;
    return;
  }

  inbox.className = "mb-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3";
  inbox.innerHTML = `
    <div class="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2">
      <h3 class="text-sm font-extrabold">Program Messages (${messages.length})</h3>
    </div>
    <div class="divide-y divide-slate-100 dark:divide-slate-800">
      ${messages.map(m => `
        <div class="py-3 space-y-1 ${m.is_read ? "" : "bg-amber-50/60 dark:bg-amber-950/20 px-3 rounded-xl"}">
          <div class="flex items-center justify-between gap-2">
            <span class="text-xs font-extrabold">${escapeHtml(m.subject)}</span>
            <div class="flex items-center gap-2.5 shrink-0">
              <span class="text-[11px] text-slate-400">${new Date(m.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric" })} • From ${escapeHtml(m.sender_alias)}</span>
              <button type="button" data-delete-msg-id="${m.id}" class="delete-direct-msg-btn text-[11px] font-bold text-red-600 hover:text-red-700 hover:underline">Delete</button>
            </div>
          </div>
          <p class="text-xs text-slate-600 dark:text-slate-300 whitespace-pre-line">${escapeHtml(m.body)}</p>
        </div>
      `).join("")}
    </div>
  `;

  inbox.querySelectorAll(".delete-direct-msg-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const msgId = btn.dataset.deleteMsgId;
      if (!msgId) return;
      btn.disabled = true;
      btn.textContent = "Deleting...";
      const { data: { user: curUser } } = await supabase.auth.getUser(); const { error } = await supabase.rpc("delete_my_direct_message", { p_message_id: msgId, p_user_id: curUser?.id || window.currentUserProfile?.id || null });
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

function getFilteredAdminSessions(data) {
  const all = data?.all_sessions || [];
  if (adminTrackFilter === "ALL") return all;
  return all.filter(s => s.track_label === adminTrackFilter);
}

function switchMainView(viewName, data) {
  const panels = {
    sessions: "sessionsPanel",
    leaderboard: "leaderboardPanel",
    badges: "badgesPanel",
    notifications: "settingsPanel"
  };

  Object.values(panels).forEach(id => {
    document.getElementById(id)?.classList.add("hidden");
  });

  const targetId = panels[viewName] || "sessionsPanel";
  document.getElementById(targetId)?.classList.remove("hidden");

  document.querySelectorAll(".top-nav-link").forEach(btn => {
    const active = btn.getAttribute("data-nav") === viewName;
    btn.className = active
      ? "top-nav-link px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-brand-charcoal dark:bg-amber-600 text-white shadow-sm transition"
      : "top-nav-link px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-brand-charcoal dark:hover:text-white transition";
  });

  if (viewName === "sessions" && data) {
    renderSessions(adminShowAll && data.is_admin ? getFilteredAdminSessions(data) : (data.sessions || []));
  }
}

function setupAdminControls(data) {
  // Remove any leftover middle tab buttons if cached in DOM
  document.querySelectorAll(".dash-tab-btn").forEach(b => b.parentElement?.remove());

  const headerInner = document.querySelector("header > div");
  const navControls = document.getElementById("navUserControls");

  let centerNav = document.getElementById("primaryTopNav");
  if (!centerNav && headerInner && navControls) {
    centerNav = document.createElement("nav");
    centerNav.id = "primaryTopNav";
    centerNav.className = "flex flex-wrap items-center justify-center sm:justify-start gap-1 w-full sm:w-auto order-3 sm:order-none bg-slate-100/90 dark:bg-slate-800/90 p-1 rounded-xl border border-slate-200/80 dark:border-slate-700";
    headerInner.insertBefore(centerNav, navControls);
  }

  if (centerNav) {
    const totalCount = (data.all_sessions || []).length;
    centerNav.innerHTML = `
      <button type="button" data-nav="sessions" class="top-nav-link px-3.5 py-1.5 rounded-lg text-xs font-extrabold bg-brand-charcoal dark:bg-amber-600 text-white shadow-sm transition">Masterclass</button>
      <button type="button" data-nav="leaderboard" class="top-nav-link px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-brand-charcoal dark:hover:text-white transition">Leaderboard</button>
      <button type="button" data-nav="badges" class="top-nav-link px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-brand-charcoal dark:hover:text-white transition">Badges</button>
      <button type="button" data-nav="notifications" class="top-nav-link px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-brand-charcoal dark:hover:text-white transition">Profile</button>
      ${data.is_admin ? `<button type="button" id="adminShowAllBtn" class="px-3.5 py-1.5 rounded-lg text-xs font-extrabold transition ${
        adminShowAll
          ? "bg-amber-600 text-white shadow-sm"
          : "text-amber-700 dark:text-amber-400 hover:bg-amber-100/70"
      }">${adminShowAll ? `Admin: All (${totalCount})` : "Admin View"}</button>` : ""}
    `;

    centerNav.querySelectorAll(".top-nav-link").forEach(btn => {
      btn.onclick = () => switchMainView(btn.getAttribute("data-nav"), data);
    });
  }

  let adminPanel = document.getElementById("adminManagerPanel");
  if (!data.is_admin) {
    if (adminPanel) adminPanel.remove();
    return;
  }

  // The floating Program Q&A button sits over the admin panel's right-hand
  // controls on narrow screens, so hide it while the Admin view is on.
  // It stays available on every other view.
  const chatWidget = document.getElementById("kbChatWidget");
  if (chatWidget) {
    const hideChat = Boolean(adminShowAll);
    chatWidget.classList.toggle("hidden", hideChat);
    if (hideChat) {
      document.getElementById("kbChatPanel")?.classList.add("hidden");
      document.getElementById("kbChatBackdrop")?.classList.add("hidden");
    }
  }

  const adminBtn = document.getElementById("adminShowAllBtn");
  if (adminBtn) {
    adminBtn.onclick = async () => {
      adminShowAll = !adminShowAll;
      setupAdminControls(data);
      switchMainView("sessions", data);
      if (adminShowAll) await loadAdminRoster();
    };
  }

  if (!adminPanel) {
    adminPanel = document.createElement("section");
    adminPanel.id = "adminManagerPanel";
    const dashView = document.getElementById("dashboardView");
    dashView.insertBefore(adminPanel, dashView.children[1]);
  }

  if (!adminShowAll) {
    adminPanel.className = "hidden";
    return;
  }

  const tracks = ["ALL", ...Array.from(new Set((data.all_sessions || []).map(s => s.track_label)))];

  adminPanel.className = "rounded-2xl border-2 border-amber-400 bg-amber-50/70 dark:bg-slate-900 p-5 space-y-4";
  adminPanel.innerHTML = `
    <div class="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-amber-200 dark:border-slate-800 pb-3">
      <div>
        <h3 class="text-sm font-extrabold text-brand-charcoal dark:text-white">Admin Inspector, Session Editor &amp; Team Roles</h3>
        <p class="text-xs text-slate-600 dark:text-slate-400">Browse or edit any past or future Masterclass session below, or manage Admin access.</p>
      </div>
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <select id="adminCohortSelect" class="max-w-full text-xs font-bold px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
          ${tracks.map(t => `<option value="${escapeHtml(t)}" ${t === adminTrackFilter ? "selected" : ""}>${t === "ALL" ? `All Cohorts (${(data.all_sessions || []).length})` : escapeHtml(t)}</option>`).join("")}
        </select>
        <form id="promoteAdminForm" class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <input id="promoteEmailInput" type="email" required placeholder="teammate@foundersfirstcdc.org" class="min-w-[180px] flex-1 text-xs px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          <button type="submit" class="text-xs font-bold px-3.5 py-2 rounded-lg bg-brand-charcoal text-white hover:bg-slate-800">Grant Admin</button><button type="button" id="reloadAdminRosterBtn" onclick="loadAdminRoster()" class="text-xs font-bold px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-brand-charcoal">Reload Users</button>
        </form>
      </div>
    </div>
    <div id="adminRosterList" class="text-xs text-slate-500">Loading registered members...</div>
  `;

  document.getElementById("adminCohortSelect").onchange = (e) => {
    adminTrackFilter = e.target.value;
    renderSessions(getFilteredAdminSessions(data));
  };

  document.getElementById("promoteAdminForm").onsubmit = async (e) => {
    e.preventDefault();
    const email = document.getElementById("promoteEmailInput").value.trim();
    if (!confirm(`Grant full Admin rights to ${email}?`)) return;
    const { error } = await supabase.rpc("admin_set_user_role", {
      p_target_email: email,
      p_new_role: "admin"
    });
    if (error) {
      showToast(error.message, true);
    } else {
      showToast(`${email} is now an Admin!`);
      document.getElementById("promoteEmailInput").value = "";
      await loadAdminRoster();
    }
  };
}

function toLocalDatetimeInputValue(isoStr) {
  const d = new Date(isoStr);
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// Dismiss a modal by tapping its backdrop (the overlay itself) or pressing
// Escape. Wiring is once-per-element; safe to call on every open.
function wireModalDismiss(modal) {
  if (!modal || modal.dataset.dismissWired) return;
  modal.dataset.dismissWired = "1";
  modal.addEventListener("click", (e) => {
    if (e.target === modal) modal.classList.add("hidden");
  });
}

// Escape closes whichever modal is open (member or admin).
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  ["surveyModal", "successWorkModal", "adminEditSessionModal", "adminBonusModal", "adminDmModal", "adminSwReviewModal"].forEach((id) => {
    document.getElementById(id)?.classList.add("hidden");
  });
});

function openEditSessionModal(s) {
  let modal = document.getElementById("adminEditSessionModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "adminEditSessionModal";
    modal.className = "fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center overflow-y-auto p-4";
    document.body.appendChild(modal);
  }

  modal.classList.remove("hidden");
  wireModalDismiss(modal);
  modal.innerHTML = `
    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 shadow-2xl space-y-4">
      <div class="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
        <div class="min-w-0">
          <span class="text-[11px] font-extrabold text-amber-700">${escapeHtml(s.track_label)} • ID: ${escapeHtml(s.id)}</span>
          <h3 class="text-base font-extrabold">Edit Workshop Session</h3>
        </div>
        <button type="button" id="closeEditSessionBtn" class="shrink-0 text-xs font-bold px-2.5 py-1 rounded-lg border border-slate-300">Close</button>
      </div>
      <form id="adminEditSessionForm" class="space-y-3">
        <div>
          <label class="block text-xs font-bold mb-1">Session Title</label>
          <input id="editSessTitle" type="text" required value="${escapeHtml(s.title)}" class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold mb-1">Start Date &amp; Time (Local)</label>
            <input id="editSessStart" type="datetime-local" required value="${toLocalDatetimeInputValue(s.starts_at)}" class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </div>
          <div>
            <label class="block text-xs font-bold mb-1">End Date &amp; Time (Local)</label>
            <input id="editSessEnd" type="datetime-local" required value="${toLocalDatetimeInputValue(s.ends_at)}" class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold mb-1">Zoom Join URL</label>
          <input id="editSessZoom" type="url" placeholder="https://us02web.zoom.us/j/..." value="${escapeHtml(s.zoom_join_url || "")}" class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
        </div>
        <div>
          <label class="block text-xs font-bold mb-1">SuccessWork Prompt</label>
          <textarea id="editSessSw" rows="3" placeholder="Enter SuccessWork prompt..." class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">${escapeHtml(s.successwork_prompt || "")}</textarea>
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" id="cancelEditSessionBtn" class="text-xs font-bold px-4 py-2 rounded-xl border border-slate-300">Cancel</button>
          <button type="submit" class="text-xs font-extrabold px-5 py-2 rounded-xl bg-brand-charcoal text-white hover:bg-slate-800">Save Session</button>
        </div>
      </form>
    </div>
  `;

  document.getElementById("closeEditSessionBtn").onclick = () => modal.classList.add("hidden");
  document.getElementById("cancelEditSessionBtn").onclick = () => modal.classList.add("hidden");

  document.getElementById("adminEditSessionForm").onsubmit = async (e) => {
    e.preventDefault();
    const startsIso = new Date(document.getElementById("editSessStart").value).toISOString();
    const endsIso = new Date(document.getElementById("editSessEnd").value).toISOString();

    const { error } = await supabase.rpc("admin_update_session", {
      p_session_id: s.id,
      p_title: document.getElementById("editSessTitle").value.trim(),
      p_starts_at: startsIso,
      p_ends_at: endsIso,
      p_zoom_join_url: document.getElementById("editSessZoom").value.trim(),
      p_successwork_prompt: document.getElementById("editSessSw").value.trim()
    });

    if (error) {
      showToast(error.message, true);
    } else {
      modal.classList.add("hidden");
      showToast(`Saved changes to ${s.id}!`);
      await loadAuthenticatedDashboard();
    }
  };
}

async function loadAdminRoster() {
  const list = document.getElementById("adminRosterList");
  if (!list) return;
  const { data, error } = await supabase.rpc("admin_list_profiles");
  if (error || !data) {
    list.textContent = error?.message || "Unable to load users.";
    return;
  }

  list.innerHTML = `
    <div class="text-[11px] font-bold text-slate-500 mb-2">Registered Users (${data.length})</div>
    <div class="divide-y divide-amber-200/70 dark:divide-slate-800">
      ${data.map(u => {
        const isCurrentUser = u.public_alias === dashboardState?.alias;
        return `
          <div class="py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div class="min-w-0 flex-1 space-y-0.5">
              <div>
                <span class="font-bold text-brand-charcoal dark:text-white">${escapeHtml(u.public_alias)}</span>
                <span class="text-slate-500 ml-1.5 break-words">(${escapeHtml(u.email)})</span>
                <span class="ml-2 text-[10px] font-extrabold px-2 py-0.5 rounded-full ${u.role === "admin" ? "bg-amber-600 text-white" : "bg-slate-200 text-slate-700"}">${escapeHtml(u.role)}</span>
                <span class="ml-1.5 text-[11px] font-extrabold text-amber-700">${Number(u.score)} pts</span>
              </div>
              <div class="text-[11px] text-slate-500">
                Tracks: ${escapeHtml((u.assigned_tracks || []).join(", "))} • SMS: ${u.sms_opt_in ? `Opted In (${escapeHtml(u.phone_number)})` : "Off"}
              </div>
            </div>
            <div class="flex flex-wrap items-center gap-1.5">
              <button type="button" data-uid="${escapeHtml(u.id)}" data-alias="${escapeHtml(u.public_alias)}" class="award-bonus-btn text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700">+ Bonus Pts</button>
              <button type="button" data-uid="${escapeHtml(u.id)}" data-alias="${escapeHtml(u.public_alias)}" data-email="${escapeHtml(u.email)}" data-sms="${u.sms_opt_in ? "1" : "0"}" class="send-dm-btn text-[11px] font-bold px-2.5 py-1 rounded-lg bg-brand-charcoal text-white hover:bg-slate-800">Message</button>
              ${isCurrentUser
                ? `<span class="text-[11px] font-semibold text-slate-400 px-1.5">Protected</span>`
                : `<button type="button" data-email="${escapeHtml(u.email)}" data-next-role="${u.role === "admin" ? "member" : "admin"}" class="toggle-role-btn text-[11px] font-bold px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:border-brand-charcoal">
                    ${u.role === "admin" ? "Revoke Admin" : "Grant Admin"}
                  </button>`
              }
            </div>
          </div>
        `;
      }).join("")}
    </div>
  `;

  document.querySelectorAll(".award-bonus-btn").forEach(btn => {
    btn.onclick = () => openBonusPointsModal(
      btn.getAttribute("data-uid"),
      btn.getAttribute("data-alias")
    );
  });

  document.querySelectorAll(".send-dm-btn").forEach(btn => {
    btn.onclick = () => openDirectMessageModal(
      btn.getAttribute("data-uid"),
      btn.getAttribute("data-alias"),
      btn.getAttribute("data-email"),
      btn.getAttribute("data-sms") === "1"
    );
  });

  document.querySelectorAll(".toggle-role-btn").forEach(btn => {
    btn.onclick = async () => {
      const email = btn.getAttribute("data-email");
      const nextRole = btn.getAttribute("data-next-role");
      if (!confirm(`Change ${email} role to ${nextRole.toUpperCase()}?`)) return;
      const { error: roleErr } = await supabase.rpc("admin_set_user_role", {
        p_target_email: email,
        p_new_role: nextRole
      });
      if (roleErr) showToast(roleErr.message, true);
      else {
        showToast(`Updated ${email} to ${nextRole}.`);
        await loadAdminRoster();
      }
    };
  });
}

function openBonusPointsModal(userId, alias) {
  let modal = document.getElementById("adminBonusModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "adminBonusModal";
    modal.className = "fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center overflow-y-auto p-4";
    document.body.appendChild(modal);
  }
  modal.classList.remove("hidden");
  wireModalDismiss(modal);
  modal.innerHTML = `
    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 shadow-2xl space-y-4">
      <div class="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
        <h3 class="min-w-0 text-base font-extrabold">Award Bonus Points to ${escapeHtml(alias)}</h3>
        <button type="button" id="closeBonusModalBtn" class="shrink-0 text-xs font-bold px-2.5 py-1 rounded-lg border border-slate-300">Close</button>
      </div>
      <form id="adminBonusForm" class="space-y-3">
        <div>
          <label class="block text-xs font-bold mb-1">Bonus Points Amount</label>
          <input id="bonusPointsInput" type="number" required value="50" min="-1000" max="1000" class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
        </div>
        <div>
          <label class="block text-xs font-bold mb-1">Reason (Internal Audit Note)</label>
          <input id="bonusReasonInput" type="text" required placeholder="e.g., Peer pitch spotlight / Milestone completion" class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" id="cancelBonusBtn" class="text-xs font-bold px-4 py-2 rounded-xl border border-slate-300">Cancel</button>
          <button type="submit" class="text-xs font-extrabold px-5 py-2 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700">Award Points</button>
        </div>
      </form>
    </div>
  `;
  document.getElementById("closeBonusModalBtn").onclick = () => modal.classList.add("hidden");
  document.getElementById("cancelBonusBtn").onclick = () => modal.classList.add("hidden");
  document.getElementById("adminBonusForm").onsubmit = async (e) => {
    e.preventDefault();
    const pts = Number(document.getElementById("bonusPointsInput").value);
    const reason = document.getElementById("bonusReasonInput").value.trim();
    const { error } = await supabase.rpc("admin_award_bonus_points", {
      p_target_user_id: userId,
      p_points: pts,
      p_reason: reason,
      p_track_label: dashboardState?.active_track || "Masterclass 5"
    });
    if (error) showToast(error.message, true);
    else {
      modal.classList.add("hidden");
      showToast(`Awarded ${pts > 0 ? "+" : ""}${pts} pts to ${alias}!`);
      await loadAuthenticatedDashboard();
      if (adminShowAll) await loadAdminRoster();
    }
  };
}

function openDirectMessageModal(userId, alias, email, hasSms) {
  let modal = document.getElementById("adminDmModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "adminDmModal";
    modal.className = "fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center overflow-y-auto p-4";
    document.body.appendChild(modal);
  }
  modal.classList.remove("hidden");
  wireModalDismiss(modal);
  modal.innerHTML = `
    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 shadow-2xl space-y-4">
      <div class="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
        <div class="min-w-0">
          <h3 class="text-base font-extrabold">Message ${escapeHtml(alias)}</h3>
          <p class="text-[11px] text-slate-500">${escapeHtml(email)}</p>
        </div>
        <button type="button" id="closeDmModalBtn" class="shrink-0 text-xs font-bold px-2.5 py-1 rounded-lg border border-slate-300">Close</button>
      </div>
      <form id="adminDmForm" class="space-y-3">
        <div>
          <label class="block text-xs font-bold mb-1">Subject</label>
          <input id="dmSubjectInput" type="text" required placeholder="Cohort check-in / Action-plan feedback" class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
        </div>
        <div>
          <label class="block text-xs font-bold mb-1">Message</label>
          <textarea id="dmBodyInput" rows="4" required placeholder="Write your message..." class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"></textarea>
        </div>
        <div class="space-y-1.5 pt-1 text-xs">
          <label class="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked disabled class="rounded" />
            <span>Post to Member's Program Messages</span>
          </label>
          <label class="flex items-center gap-2 font-semibold">
            <input id="dmSendEmailCheck" type="checkbox" checked class="rounded" />
            <span>Also send via Email (${escapeHtml(email)})</span>
          </label>
          <label class="flex items-center gap-2 font-semibold ${hasSms ? "" : "text-slate-400"}">
            <input id="dmSendSmsCheck" type="checkbox" ${hasSms ? "" : "disabled"} class="rounded" />
            <span>Also send via SMS ${hasSms ? "(Opted In)" : "(Member not opted into SMS)"}</span>
          </label>
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" id="cancelDmBtn" class="text-xs font-bold px-4 py-2 rounded-xl border border-slate-300">Cancel</button>
          <button type="submit" id="sendDmSubmitBtn" class="text-xs font-extrabold px-5 py-2 rounded-xl bg-brand-charcoal text-white hover:bg-slate-800">Send Message</button>
        </div>
      </form>
    </div>
  `;
  document.getElementById("closeDmModalBtn").onclick = () => modal.classList.add("hidden");
  document.getElementById("cancelDmBtn").onclick = () => modal.classList.add("hidden");
  document.getElementById("adminDmForm").onsubmit = async (e) => {
    e.preventDefault();
    const btn = document.getElementById("sendDmSubmitBtn");
    btn.disabled = true;
    btn.textContent = "Sending...";
    const { data: sessionData } = await supabase.auth.getSession();
    const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-send-message`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${sessionData.session?.access_token}`
      },
      body: JSON.stringify({
        recipient_user_id: userId,
        subject: document.getElementById("dmSubjectInput").value.trim(),
        body: document.getElementById("dmBodyInput").value.trim(),
        send_email: document.getElementById("dmSendEmailCheck").checked,
        send_sms: document.getElementById("dmSendSmsCheck").checked
      })
    });
    btn.disabled = false;
    btn.textContent = "Send Message";
    const result = await res.json().catch(() => ({}));
    if (!res.ok) showToast(result.error || "Failed to send message.", true);
    else {
      modal.classList.add("hidden");
      showToast(`Message sent to ${alias}!`);
      await loadAuthenticatedDashboard();
    }
  };
}
function renderLiveWorkshopBanner(liveSession, sessions) {
  let banner = document.getElementById("liveWorkshopCallout");
  if (!banner) {
    banner = document.createElement("div");
    banner.id = "liveWorkshopCallout";
    const heroSection = document.querySelector("#dashboardView > section");
    heroSection.appendChild(banner);
  }

  if (!liveSession) {
    banner.className = "hidden";
    banner.innerHTML = "";
    return;
  }

  const fullSession = sessions.find(x => x.id === liveSession.id) || liveSession;
  const dueText = getSuccessWorkDueLabel(fullSession);

  banner.className = "mt-4 rounded-xl border-2 border-amber-400 bg-amber-50/90 dark:bg-amber-950/40 dark:border-amber-600 p-4 flex flex-col md:flex-row md:items-center justify-between gap-4";
  banner.innerHTML = `
    <div class="space-y-1">
      <div class="flex flex-wrap items-center gap-2">
        <span class="inline-flex items-center gap-1.5 text-[11px] font-extrabold bg-emerald-600 text-white px-2.5 py-0.5 rounded-full">
          <span class="w-1.5 h-1.5 rounded-full bg-white animate-pulse"></span>LIVE WORKSHOP
        </span>
        <span class="text-xs font-extrabold text-brand-charcoal dark:text-white">${escapeHtml(liveSession.title)}</span>
      </div>
      <p class="text-xs text-slate-700 dark:text-slate-300">
        ${liveSession.survey_open && !liveSession.survey_done
          ? "<strong>Session Survey Open:</strong> Submit your Session Survey to earn attendance points and unlock today's SuccessWork (" + escapeHtml(dueText) + ")."
          : liveSession.checked_in
            ? "You are <strong>Checked In</strong> on standings. Each session's survey and SuccessWork stay open until one week after the last session of this Masterclass."
            : "Live check-in is open now through 15 minutes after the session ends."}
      </p>
    </div>
    <div class="flex flex-wrap items-center gap-2 shrink-0">
      ${liveSession.checked_in
        ? `<span class="inline-flex items-center gap-1.5 text-xs font-extrabold px-3.5 py-2 rounded-xl bg-emerald-100 text-emerald-800 border border-emerald-300"><span class="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>Checked In • Live</span>`
        : `<button type="button" id="bannerCheckInBtn" class="text-xs font-extrabold px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition">Check In to Workshop</button>`
      }
      ${liveSession.survey_open && !liveSession.survey_done
        ? `<button type="button" id="bannerSurveyBtn" class="text-xs font-extrabold px-4 py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white shadow-sm">Take Session Survey</button>`
        : `<button type="button" disabled class="text-xs font-bold px-3.5 py-2 rounded-xl bg-slate-200 text-slate-400 cursor-not-allowed">Session Survey</button>`
      }
    </div>
  `;

  document.getElementById("bannerCheckInBtn")?.addEventListener("click", () => handleLiveCheckIn(liveSession.id));
  document.getElementById("bannerSurveyBtn")?.addEventListener("click", () => openSurveyModal(fullSession));
}

function openSurveyModal(s) {
  document.getElementById("surveySessionId").value = s.id;
  document.getElementById("surveyModalTitle").textContent = `Session Survey: ${s.title}`;
  document.getElementById("attendanceConfirmCheck").checked = false;
  document.getElementById("selectedNpsScore").value = "";
  document.querySelectorAll(".nps-score-btn").forEach(x => x.classList.remove("bg-amber-600", "text-white"));
  document.getElementById("surveyCommentInput").value = "";
  validateSurveyForm();
  document.getElementById("surveyModal").classList.remove("hidden");
}

function openSuccessWorkModal(s) {
  const dueText = getSuccessWorkDueLabel(s);
  const win = getSessionWindowFor(s);
  document.getElementById("swSessionId").value = s.id;
  document.getElementById("swModalTitle").textContent = `SuccessWork • ${s.title}`;
  const pdfUrl = s.successwork_pdf_url || s.worksheet_pdf_url || "";
  const promptText = s.successwork_prompt || "Complete your session SuccessWork reflection, action steps, or upload your supporting PDF/image below.";
  document.getElementById("swModalPrompt").innerHTML = `
    <div class="space-y-2">
      <div><strong>${escapeHtml(dueText)}</strong></div>
      <div>${escapeHtml(promptText)}</div>
      ${pdfUrl ? `<div class="pt-1"><a href="${escapeHtml(pdfUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-700 dark:text-amber-400 underline">Download Session Worksheet (PDF)</a></div>` : ""}
    </div>
  `;
  document.getElementById("swSubmissionText").value = "";
  document.getElementById("swDisclaimerCheck").checked = false;
  clearInlineError(document.getElementById("swInlineError"));
  // Prerequisite + window, stated before the member writes anything
  // (item 9). The submit button is disabled while locked so no work
  // can be lost to a late rejection.
  const notice = document.getElementById("swPrereqNotice");
  const submitBtn = document.getElementById("submitSwBtn");
  if (win.state === "upcoming") {
    notice.textContent = `SuccessWork for this session opens ${formatSessionStartPT(win.opensAt)} — come back then to submit.`;
    submitBtn.disabled = true;
  } else if (win.state === "closed") {
    notice.textContent = `Submissions for this session closed ${formatShortDatePT(win.closesAt)}.`;
    submitBtn.disabled = true;
  } else if (!s.survey_done) {
    notice.textContent = `Complete the Session Survey for this session first to unlock SuccessWork. SuccessWork stays open until ${formatShortDatePT(win.closesAt)}.`;
    submitBtn.disabled = true;
  } else {
    notice.textContent = `Survey complete — SuccessWork is open until ${formatShortDatePT(win.closesAt)}.`;
    submitBtn.disabled = false;
  }
  notice.classList.remove("hidden");
  document.getElementById("successWorkModal").classList.remove("hidden");
}

// Expose on window: the SuccessWork file-viewer enhancement below wraps
// window.openSuccessWorkModal to show a member's previous submission. (It
// previously read window.openSuccessWorkModal before it was ever assigned,
// so the previous-submission box never appeared.)
window.openSuccessWorkModal = openSuccessWorkModal;

function renderSessions(sessions) {
  const container = document.getElementById("sessionsContainer");
  container.innerHTML = sessions.map((s) => {
    const locked = Boolean(s.is_locked);
    const win = getSessionWindowFor(s);
    const windowOpen = win.state === "open";
    // Check In stays live-only (server's checkin_open window); the
    // survey + SuccessWork follow the session availability window (item 1).
    const checkinOpen = Boolean(s.checkin_open) && !locked;
    const surveyOpen = Boolean(s.survey_open) && windowOpen && !locked;
    const swUnlocked = Boolean(s.survey_done) && windowOpen && !locked;
    const dueLabel = getSuccessWorkDueLabel(s);

    // Check-In: grey & disabled unless within 15m before start to 15m after end
    const checkInControl = s.checked_in
      ? `<span class="inline-flex items-center justify-center gap-1.5 text-xs font-bold px-3 py-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>Checked In</span>`
      : checkinOpen
        ? `<button data-sid="${escapeHtml(s.id)}" class="live-checkin-btn text-xs font-bold px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm transition">Check In</button>`
        : `<button type="button" disabled class="text-xs font-bold px-3.5 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed">Check In</button>`;

    // Session Survey: locked before the session starts (shows the unlock
    // date) or after the window closes; the server flag still applies
    // on top (e.g. the prior-session prerequisite).
    const surveyControl = s.survey_done
      ? `<span class="flex-1 text-center text-xs font-bold py-2 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">Survey Submitted</span>`
      : surveyOpen
        ? `<button data-sid="${escapeHtml(s.id)}" class="open-survey-btn flex-1 text-xs font-bold py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white shadow-sm transition">Session Survey</button>`
        : win.state === "upcoming"
          ? `<button type="button" disabled title="Session Survey — Opens ${formatSessionStartPT(win.opensAt)}" class="flex-1 text-xs font-bold py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed">Session Survey — Opens ${formatShortDatePT(win.opensAt)}</button>`
          : win.state === "closed"
            ? `<button type="button" disabled title="Closed ${formatShortDatePT(win.closesAt)}" class="flex-1 text-xs font-bold py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed">Survey Closed</button>`
            : `<button type="button" disabled title="Complete the prior session's survey to unlock this survey" class="flex-1 text-xs font-bold py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed">Survey Locked</button>`;

    return `
      <div class="rounded-2xl border p-5 flex flex-col justify-between bg-white dark:bg-slate-900 ${
        surveyOpen && !s.survey_done ? "border-amber-400 ring-1 ring-amber-300" : "border-slate-200 dark:border-slate-800"
      }">
        <div>
          <div class="flex items-center justify-between gap-2 mb-2">
            <span class="text-xs font-bold text-slate-500">${formatSessionStartPT(s.starts_at)}</span>
            <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
              s.survey_done && s.successwork_done
                ? "bg-emerald-100 text-emerald-800"
                : locked
                  ? "bg-slate-200 text-slate-600"
                  : win.state === "closed"
                    ? "bg-slate-200 text-slate-600"
                    : surveyOpen && !s.survey_done
                      ? "bg-amber-500 text-white"
                      : checkinOpen
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-slate-100 text-slate-600"
            }">${
              s.survey_done && s.successwork_done
                ? "Completed"
                : locked
                  ? "Concluded"
                  : win.state === "closed"
                    ? "Closed"
                    : surveyOpen && !s.survey_done
                      ? "Survey Open"
                      : checkinOpen
                        ? "Live Now"
                        : "Upcoming"
            }</span>
          </div>

          <div class="flex items-start justify-between gap-2">
            <h3 class="text-base font-extrabold">${escapeHtml(s.title)}</h3>
            ${adminShowAll && dashboardState?.is_admin
              ? `<button type="button" data-sid="${escapeHtml(s.id)}" class="edit-session-btn shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-brand-charcoal bg-slate-50 dark:bg-slate-800">Edit</button>`
              : ""
            }
          </div>

          ${swUnlocked
            ? `<div class="mt-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 space-y-1">
                 <div class="flex items-center justify-between gap-2">
                   <span class="text-[11px] font-extrabold text-amber-700 dark:text-amber-400">SuccessWork</span>
                   <span class="text-[11px] font-bold text-slate-600 dark:text-slate-300">${escapeHtml(dueLabel)}</span>
                 </div>
                 <p class="text-xs text-slate-600 dark:text-slate-300">${escapeHtml(s.successwork_prompt || "Submit your session action plan or upload supporting work.")}</p>
               </div>`
            : ""
          }

          ${s.ai_recap_notes
            ? `<div class="mt-2 p-2.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 text-xs text-slate-700 dark:text-slate-300">
                 <strong>Session Recap:</strong> ${escapeHtml(s.ai_recap_notes)}
               </div>`
            : ""
          }
        </div>

        <div class="mt-5 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2">
          ${checkInControl}
          ${surveyControl}
          ${s.successwork_done
            ? `<button data-sid="${escapeHtml(s.id)}" class="open-hw-btn flex-1 text-center text-xs font-bold py-2 px-3 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition">SuccessWork ✓</button>`
            : swUnlocked
              ? `<button data-sid="${escapeHtml(s.id)}" class="open-hw-btn flex-1 text-xs font-bold py-2 px-3 rounded-xl border border-slate-300 dark:border-slate-700 hover:border-brand-charcoal dark:hover:border-amber-500 transition">SuccessWork</button>`
              : win.state === "upcoming"
                ? `<button type="button" disabled title="SuccessWork — Opens ${formatSessionStartPT(win.opensAt)}" class="flex-1 text-xs font-bold py-2 px-3 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed">SuccessWork — Opens ${formatShortDatePT(win.opensAt)}</button>`
                : win.state === "closed"
                  ? `<button type="button" disabled title="Closed ${formatShortDatePT(win.closesAt)}" class="flex-1 text-xs font-bold py-2 px-3 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed">SuccessWork Closed</button>`
                  : `<button type="button" disabled title="Complete the Session Survey for this session first to unlock SuccessWork" class="flex-1 text-xs font-bold py-2 px-3 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed">Locked — Survey First</button>`
          }
        </div>
      </div>
    `;
  }).join("");

  document.querySelectorAll(".live-checkin-btn").forEach(btn => {
    btn.addEventListener("click", () => handleLiveCheckIn(btn.getAttribute("data-sid")));
  });

  document.querySelectorAll(".open-survey-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const s = sessions.find(x => x.id === btn.getAttribute("data-sid"));
      if (s) openSurveyModal(s);
    });
  });

  document.querySelectorAll(".open-hw-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const s = sessions.find(x => x.id === btn.getAttribute("data-sid"));
      // Call through window so the SuccessWork file-viewer enhancement
      // (previous-submission box) runs — see window.openSuccessWorkModal.
      if (s) window.openSuccessWorkModal(s);
    });
  });

  document.querySelectorAll(".edit-session-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const s = sessions.find(x => x.id === btn.getAttribute("data-sid"));
      if (s) openEditSessionModal(s);
    });
  });
}

function renderLeaderboard(standings, trackLabel, isLocked) {
  const container = document.getElementById("leaderboardContainer");
  container.innerHTML = `
    <div class="space-y-4">
      <div class="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
        <h3 class="text-lg font-extrabold">${isLocked ? "Final Locked Standings" : "Live Cohort Standings"} (${escapeHtml(trackLabel)})</h3>
        ${isLocked ? `<span class="text-xs font-bold bg-amber-100 text-amber-800 px-2.5 py-1 rounded-full">Official Final</span>` : ""}
      </div>
      <div class="divide-y divide-slate-100 dark:divide-slate-800">
        ${standings.map(row => `
          <div class="py-3 px-2 flex items-center justify-between gap-2 ${row.is_me ? "bg-amber-50/70 dark:bg-amber-950/30 rounded-lg" : ""}">
            <div class="flex items-center gap-2.5 min-w-0">
              <span class="text-xs font-extrabold text-slate-400 w-6 shrink-0">#${Number(row.rank)}</span>
              ${row.avatar_url
                ? `<img src="${escapeHtml(row.avatar_url)}" alt="" class="w-7 h-7 rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0" />`
                : `<span class="w-7 h-7 rounded-full bg-slate-200 dark:bg-slate-800 text-[11px] font-extrabold flex items-center justify-center shrink-0">${escapeHtml((row.alias || "?").slice(0, 1).toUpperCase())}</span>`
              }
              ${row.logo_url
                ? `<img src="${escapeHtml(row.logo_url)}" alt="" class="w-6 h-6 rounded-md object-contain bg-white border border-slate-200 p-0.5 shrink-0" />`
                : ""
              }
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <span class="text-sm font-bold truncate">${escapeHtml(row.alias)}</span>
                  ${row.is_me ? '<span class="text-[10px] bg-amber-600 text-white px-2 py-0.5 rounded-full shrink-0">You</span>' : ""}
                </div>
                ${row.company_name ? `<div class="text-[11px] text-slate-500 truncate">${escapeHtml(row.company_name)}</div>` : ""}
              </div>
              ${row.is_checked_in_live
                ? '<span class="inline-flex items-center gap-1 text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full shrink-0"><span class="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>Checked In • Live</span>'
                : ""
              }
            </div>
            <span class="text-sm font-extrabold tabular-nums shrink-0">${Number(row.score).toLocaleString()} pts</span>
          </div>
        `).join("")}
      </div>
    </div>
  `;
}

function setupTabsAndModals() {
  document.querySelectorAll(".dash-tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-tab");
      document.querySelectorAll(".dash-panel").forEach(p => p.classList.add("hidden"));
      document.getElementById(target).classList.remove("hidden");

      document.querySelectorAll(".dash-tab-btn").forEach(b => {
        b.className = "dash-tab-btn px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:text-brand-charcoal dark:hover:text-white transition";
      });
      btn.className = "dash-tab-btn px-4 py-2 rounded-xl text-xs sm:text-sm font-bold bg-brand-charcoal dark:bg-amber-600 text-white shadow-sm transition";
    });
  });

  const grid = document.getElementById("npsButtonGrid");
  for (let i = 0; i <= 10; i++) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = i;
    b.className = "nps-score-btn py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold";
    b.addEventListener("click", () => {
      document.getElementById("selectedNpsScore").value = i;
      document.querySelectorAll(".nps-score-btn").forEach(x => x.classList.remove("bg-amber-600", "text-white"));
      b.classList.add("bg-amber-600", "text-white");
      validateSurveyForm();
    });
    grid.appendChild(b);
  }

  document.getElementById("surveyCommentInput").addEventListener("input", validateSurveyForm);
  document.getElementById("attendanceConfirmCheck").addEventListener("change", validateSurveyForm);
  document.getElementById("closeSurveyModalBtn").addEventListener("click", () => document.getElementById("surveyModal").classList.add("hidden"));
  document.getElementById("cancelSurveyBtn").addEventListener("click", () => document.getElementById("surveyModal").classList.add("hidden"));

  document.getElementById("surveySubmitForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const surveyErr = document.getElementById("surveyInlineError");
    clearInlineError(surveyErr);
    const sessionId = document.getElementById("surveySessionId").value;
    // Re-check the window before submitting (the modal may be stale).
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
    const { data, error } = await supabase.rpc("submit_attendance_checkin", {
      p_session_id: sessionId,
      p_nps_score: Number(document.getElementById("selectedNpsScore").value),
      p_feedback_text: document.getElementById("surveyCommentInput").value.trim()
    });
    if (error) {
      showInlineError(surveyErr, error.message);
    } else {
      document.getElementById("surveyModal").classList.add("hidden");
      showToast(`Session Survey submitted! +${data.points_awarded} pts • SuccessWork unlocked`);
      await loadAuthenticatedDashboard();
    }
  });

  const fileInput = document.getElementById("swFileInput");
  const fileLabel = document.getElementById("swFileLabel");
  const clearBtn = document.getElementById("clearSwFileBtn");

  fileInput.addEventListener("change", () => {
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

  clearBtn.addEventListener("click", () => {
    fileInput.value = "";
    fileLabel.textContent = "Choose PDF, Excel, Slides, Doc, or Image...";
    clearBtn.classList.add("hidden");
  });

  document.getElementById("closeSwModalBtn").addEventListener("click", () => document.getElementById("successWorkModal").classList.add("hidden"));
  document.getElementById("cancelSwBtn").addEventListener("click", () => document.getElementById("successWorkModal").classList.add("hidden"));

  document.getElementById("successWorkSubmitForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const swErr = document.getElementById("swInlineError");
    clearInlineError(swErr);
    const sessionId = document.getElementById("swSessionId").value;
    // Re-check the window and the survey prerequisite BEFORE doing any
    // work (upload or RPC) so a stale modal can never lose the member's
    // notes or file to a late rejection (items 1 + 9).
    const session = findSessionById(sessionId);
    if (session) {
      const win = getSessionWindowFor(session);
      if (win.state === "upcoming") {
        showInlineError(swErr, `SuccessWork for this session opens ${formatSessionStartPT(win.opensAt)}. Your notes and file are still in this form — come back then.`);
        return;
      }
      if (win.state === "closed") {
        showInlineError(swErr, `SuccessWork for this session closed ${formatShortDatePT(win.closesAt)}.`);
        return;
      }
      if (!session.survey_done) {
        showInlineError(swErr, "Complete the Session Survey for this session first to unlock SuccessWork.");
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

    let storagePath = null;
    if (file) {
      const { data: u } = await supabase.auth.getUser();
      const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
      storagePath = `${u.user.id}/${sessionId}-${Date.now()}-${safeName}`;
      const { error: upErr } = await supabase.storage.from("cohort-successwork").upload(storagePath, file);
      if (upErr) {
        showInlineError(swErr, upErr.message);
        return;
      }
    }

    const { data, error } = await supabase.rpc("submit_successwork_entry", {
      p_session_id: sessionId,
      p_notes_text: notesText || null,
      p_storage_path: storagePath,
      p_disclaimer_accepted: true,
      p_timezone: getUserTimezone()
    });
    if (error) {
      showInlineError(swErr, error.message);
    } else {
      document.getElementById("successWorkModal").classList.add("hidden");
      showToast(`SuccessWork submitted! +${data.points_awarded} pts`);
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

async function setupKnowledgeChatWidget() {
  const panel = document.getElementById("kbChatPanel");
  const backdrop = document.getElementById("kbChatBackdrop");
  const setChatOpen = (open) => {
    panel.classList.toggle("hidden", !open);
    // On small screens the panel floats over the sign-in form: show a
    // backdrop so one tap outside it closes the panel and the form is
    // usable again (item 13).
    if (backdrop) backdrop.classList.toggle("hidden", !open || window.innerWidth >= 640);
  };
  document.getElementById("toggleKbChatBtn").addEventListener("click", () => setChatOpen(panel.classList.contains("hidden")));
  document.getElementById("closeKbChatBtn").addEventListener("click", () => setChatOpen(false));
  backdrop?.addEventListener("click", () => setChatOpen(false));

  try {
    const res = await fetch("./knowledge.txt", { cache: "no-store" });
    if (res.ok) {
      const raw = await res.text();
      knowledgeEntries = raw.split("===").map(b => b.trim()).filter(Boolean).map(b => {
        const aMatch = b.match(/A:\s*([\s\S]+)$/);
        const kMatch = b.match(/^KEYWORDS:\s*(.+)$/m);
        return {
          keywords: kMatch ? kMatch[1].toLowerCase().split(",").map(s => s.trim()) : [],
          answer: aMatch ? aMatch[1].trim() : ""
        };
      });
    }
  } catch (e) {}

  document.getElementById("kbChatForm").addEventListener("submit", (e) => {
    e.preventDefault();
    const inp = document.getElementById("kbChatInput");
    const q = inp.value.trim();
    if (!q) return;
    inp.value = "";
    const feed = document.getElementById("kbChatMessages");
    const match = knowledgeEntries.find(entry => entry.keywords.some(kw => q.toLowerCase().includes(kw)));
    feed.innerHTML += `<div class="ml-auto max-w-[85%] bg-brand-charcoal text-white rounded-2xl px-3 py-2">${escapeHtml(q)}</div>`;
    feed.innerHTML += `<div class="mr-auto max-w-[90%] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl px-3 py-2">${escapeHtml(match ? match.answer : "Check your cohort guide or contact Program Coordinator Julie Hoang at jhoang@f1stcp.com.")}</div>`;
    feed.scrollTop = feed.scrollHeight;
  });
}







// ============================================================================
// Standard Sign In & Create Account Controller (6-Digit PIN + Email Verification)
// ============================================================================
(function initStandardAuthUI() {
  const tabSignInBtn = document.getElementById("tabSignInBtn");
  const tabSignUpBtn = document.getElementById("tabSignUpBtn");
  const signInForm = document.getElementById("signInForm");
  const signUpForm = document.getElementById("signUpForm");

  if (!tabSignInBtn || !tabSignUpBtn || !signInForm || !signUpForm) return;

  // Tab switching: Sign In vs Create Account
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

  // Supabase returns the same "Token has expired or is invalid" message
  // for a wrong code and an expired code, so the client cannot tell them
  // apart — say so plainly and point at requesting a new code (item 5).
  function friendlyCodeError(err) {
    const msg = err?.message || "";
    if (/expired or is invalid/i.test(msg)) {
      return "That code doesn't match or has expired. Double-check the code from your email, or request a new code below.";
    }
    return msg || "Something went wrong. Please try again.";
  }

  // Wire a "Resend code" button: sends a fresh code, then a 60-second
  // cooldown with a countdown label (item 6).
  function attachResend(btn, sendFn, errorEl) {
    if (!btn) return;
    btn.addEventListener("click", async () => {
      clearInlineError(errorEl);
      btn.disabled = true;
      btn.textContent = "Sending...";
      try {
        await sendFn();
        showToast("New code sent — check your inbox.");
        startResendCooldown(btn, 60);
      } catch (err) {
        showInlineError(errorEl, friendlyCodeError(err));
        btn.disabled = false;
        btn.textContent = "Resend code";
      }
    });
  }

  // Sign In Form: PIN mode vs Email Code sign-in
  let signInRecoveryMode = false;
  let recoveryCodeSent = false;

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
      if (!signInRecoveryMode) {
        const pin = document.getElementById("signInPin").value.trim();
        if (!/^\d{6}$/.test(pin)) {
          throw new Error("Please enter your 6-digit numeric PIN.");
        }
        signInSubmitBtn.textContent = "Signing In...";
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password: pin
        });
        if (error) {
          // An account that hasn't verified its email yet fails PIN
          // sign-in with "Email not confirmed" — say so, and offer a
          // resend, instead of the misleading "Incorrect email or PIN."
          if (/not confirmed/i.test(error.message || "")) {
            document.getElementById("unverifiedBox")?.classList.remove("hidden");
            throw new Error("Please verify your email first — this account isn't active yet.");
          }
          throw new Error("Incorrect email or PIN. Need an account? Click 'Create Account' above, or click 'Sign in with email code'.");
        }
        showToast("Welcome back!");
      } else if (!recoveryCodeSent) {
        signInSubmitBtn.textContent = "Sending Code...";
        const { error } = await supabase.auth.signInWithOtp({
          email,
          options: { shouldCreateUser: false }
        });
        if (error) throw error;
        recoveryCodeSent = true;
        signInOtpCodeEntry.classList.remove("hidden");
        signInSubmitBtn.textContent = "Verify Code & Sign In";
        document.getElementById("signInOtpInput")?.focus();
        showToast(`8-digit code sent to ${email}!`);
      } else {
        const token = document.getElementById("signInOtpInput").value.trim();
        if (!/^\d{8}$/.test(token)) {
          throw new Error("Please enter the 8-digit code from your email.");
        }
        signInSubmitBtn.textContent = "Verifying...";
        const { error } = await supabase.auth.verifyOtp({
          email,
          token,
          type: "email"
        });
        if (error) throw error;
        showToast("Signed in! You can set a new PIN anytime in Profile.");
      }
    } catch (err) {
      const message = friendlyCodeError(err);
      // Code-entry problems go next to the code field; everything else
      // goes under the form (items 5 + 18).
      if (recoveryCodeSent && signInRecoveryMode) showInlineError(otpErr, message);
      else showInlineError(formErr, message);
      signInSubmitBtn.textContent = !signInRecoveryMode ? "Sign In" : (recoveryCodeSent ? "Verify Code & Sign In" : "Send 8-Digit Sign-In Code");
    } finally {
      signInSubmitBtn.disabled = false;
    }
  });

  // Resend the sign-in code from the code-entry screen (item 6).
  attachResend(document.getElementById("resendSignInCodeBtn"), async () => {
    const email = document.getElementById("signInEmail").value.trim().toLowerCase();
    const { error } = await supabase.auth.signInWithOtp({ email, options: { shouldCreateUser: false } });
    if (error) throw error;
  }, document.getElementById("signInOtpError"));

  // Resend the signup verification code for an unverified account, then
  // take the member to the Create Account verification step, where the
  // code is entered and their PIN is saved (item 2).
  document.getElementById("resendVerifyCodeBtn")?.addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    const email = document.getElementById("signInEmail").value.trim().toLowerCase();
    btn.disabled = true;
    try {
      const { error } = await supabase.auth.resend({ type: "signup", email });
      if (error) throw error;
      signUpCodeSent = true;
      document.getElementById("signUpVerifyCodeBox").classList.remove("hidden");
      document.getElementById("signUpSubmitBtn").textContent = "Verify Code & Finish Creating Account";
      document.getElementById("tabSignUpBtn").click();
      document.getElementById("signUpOtpCode")?.focus();
      showToast(`Verification code resent to ${email}!`);
      startResendCooldown(btn, 60);
    } catch (err) {
      showInlineError(document.getElementById("signInFormError"), friendlyCodeError(err));
      btn.disabled = false;
    }
  });

  // Create Account Form: Step 1 (Email + Alias + PIN + Age) -> Step 2 (8-Digit Email Verification)
  let signUpCodeSent = false;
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
    if (!/^\d{6}$/.test(chosenPin)) {
      showInlineError(formErr, "Please choose a 6-digit numeric PIN (numbers 0-9 only).");
      return;
    }

    signUpSubmitBtn.disabled = true;

    try {
      if (!signUpCodeSent) {
        signUpSubmitBtn.textContent = "Checking Email...";
        const { data: alreadyExists, error: checkErr } = await supabase.rpc("check_email_exists", {
          p_email: email
        });
        if (!checkErr && alreadyExists === true) {
          throw new Error("An account with this email already exists. Switch to 'Sign In' (or click 'Sign in with email code').");
        }

        signUpSubmitBtn.textContent = "Sending Verification Code...";
        const { error } = await supabase.auth.signInWithOtp({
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
        signUpSubmitBtn.textContent = "Verify Code & Finish Creating Account";
        document.getElementById("signUpOtpCode")?.focus();
        showToast(`8-digit verification code sent to ${email}!`);
      } else {
        const token = document.getElementById("signUpOtpCode").value.trim();
        if (!/^\d{8}$/.test(token)) {
          showInlineError(otpErr, "Please enter the 8-digit code sent to your email.");
          return;
        }
        signUpSubmitBtn.textContent = "Activating Account & PIN...";
        const { error: verifyErr } = await supabase.auth.verifyOtp({
          email,
          token,
          type: "email"
        });
        if (verifyErr) {
          showInlineError(otpErr, friendlyCodeError(verifyErr));
          signUpSubmitBtn.textContent = "Verify Code & Finish Creating Account";
          return;
        }

        // Immediately save their chosen 6-digit PIN onto their verified account
        const { error: pinErr } = await supabase.auth.updateUser({
          password: chosenPin
        });
        if (pinErr) throw pinErr;

        signUpCodeSent = false;
        showToast("Account created and 6-digit PIN saved! Welcome to Passport Community.");
      }
    } catch (err) {
      // Step-1 problems (email check, sending the code) go under the
      // form; verification-code problems are already shown inline above.
      showInlineError(formErr, friendlyCodeError(err));
      signUpSubmitBtn.textContent = signUpCodeSent
        ? "Verify Code & Finish Creating Account"
        : "Send Verification Code";
    } finally {
      signUpSubmitBtn.disabled = false;
    }
  });

  // Resend the signup verification code from the verification step (item 6).
  attachResend(document.getElementById("resendSignUpCodeBtn"), async () => {
    const email = document.getElementById("signUpEmail").value.trim().toLowerCase();
    const { error } = await supabase.auth.resend({ type: "signup", email });
    if (error) throw error;
  }, document.getElementById("signUpOtpError"));

  // Self-service 6-Digit PIN update card inside Profile (#settingsPanel)
  function ensureMemberPinCard() {
    const settingsPanel = document.getElementById("settingsPanel");
    if (!settingsPanel || document.getElementById("memberPinSettingsCard")) return;
    const pinCard = document.createElement("div");
    pinCard.id = "memberPinSettingsCard";
    pinCard.className = "mb-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3";
    pinCard.innerHTML = `
      <div>
        <h3 class="text-sm font-extrabold">6-Digit PIN Settings</h3>
        <p class="text-xs text-slate-500 mt-0.5">Change or reset your 6-digit numeric PIN for fast sign-in.</p>
      </div>
      <form id="updatePinForm" class="flex flex-wrap items-center gap-2">
        <input id="newMemberPinInput" type="password" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required autocomplete="new-password" placeholder="New 6-digit PIN" class="text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono tracking-widest" />
        <button type="submit" class="text-xs font-extrabold px-4 py-2 rounded-xl bg-brand-charcoal text-white hover:bg-slate-800">Update PIN</button>
      </form>
    `;
    settingsPanel.appendChild(pinCard);
    document.getElementById("updatePinForm").onsubmit = async (e) => {
      e.preventDefault();
      const newPin = document.getElementById("newMemberPinInput").value.trim();
      if (!/^\d{6}$/.test(newPin)) {
        showToast("Please enter exactly 6 numeric digits.", true);
        return;
      }
      const { error } = await supabase.auth.updateUser({ password: newPin });
      if (error) showToast(error.message, true);
      else {
        document.getElementById("newMemberPinInput").value = "";
        showToast("Your 6-digit PIN has been updated!");
      }
    };
  }

  setTimeout(ensureMemberPinCard, 800);
})();


// ============================================================================
// Guaranteed Live Cohort Standings Loader (Resilient to Early DOM Ref Changes)
// ============================================================================
(async function ensureLiveStandingsLoaded() {
  const container =
    document.getElementById("publicLeaderboardList") ||
    document.getElementById("publicStandingsList") ||
    Array.from(document.querySelectorAll("div, ul")).find(
      (el) => el.textContent && el.textContent.trim() === "Loading sanitized standings..."
    );

  if (!container) return;

  try {
    const client = window.supabaseClient || (typeof supabase !== "undefined" ? supabase : null);
    if (!client) return;

    const { data, error } = await client
      .from("public_leaderboard_enriched")
      .select("alias, track_label, score, rank, is_checked_in_live, avatar_url, logo_url, company_name")
      .eq("track_label", "Masterclass 5")
      .order("rank", { ascending: true })
      .limit(25);

    if (error) throw error;

    if (!data || data.length === 0) {
      container.innerHTML = `<p class="text-xs text-slate-500 p-3">No cohort standings posted yet.</p>`;
      return;
    }

    container.innerHTML = data
      .map(
        (row, idx) => `
        <div class="flex items-center justify-between px-4 py-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <div class="flex items-center gap-3">
            <span class="text-xs font-extrabold text-slate-400">#${row.rank ?? idx + 1}</span>
            <span class="text-sm font-extrabold text-slate-900 dark:text-white">${String(row.alias || row.public_alias || row.display_name || row.company_name || "Member").replace(/[<>&"']/g, "")}</span>
          </div>
          <span class="text-xs font-extrabold text-slate-700 dark:text-slate-300">${Number(row.score ?? 0).toLocaleString()} pts</span>
        </div>`
      )
      .join("");
  } catch (err) {
    console.error("Standings load error:", err);
    container.innerHTML = `<p class="text-xs text-rose-600 p-3">Unable to load standings: ${err.message}</p>`;
  }
})();





// Live US 10-digit formatter for #prefPhone (strips leading +1/1 automatically)
(function initUsPhoneFormatter() {
  const formatUsDigits = (val) => {
    let d = String(val || "").replace(/\D/g, "");
    if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
    d = d.slice(0, 10);
    if (d.length <= 3) return d;
    if (d.length <= 6) return `(${d.slice(0, 3)}) ${d.slice(3)}`;
    return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  };

  const phoneEl = document.getElementById("prefPhone");
  if (!phoneEl) return;
  phoneEl.addEventListener("input", () => {
    phoneEl.value = formatUsDigits(phoneEl.value);
  });
  setTimeout(() => {
    if (phoneEl.value) phoneEl.value = formatUsDigits(phoneEl.value);
  }, 600);
})();



// Automatically populate #adminRosterList whenever Admin Inspector re-renders
(function initAdminRosterAutoLoader() {
  let loadingNow = false;
  const triggerIfNeeded = async () => {
    const list = document.getElementById("adminRosterList");
    if (!list || loadingNow) return;
    if (list.textContent.trim() === "Loading registered members...") {
      loadingNow = true;
      try {
        await loadAdminRoster();
      } finally {
        loadingNow = false;
      }
    }
  };

  const observer = new MutationObserver(() => {
    triggerIfNeeded();
  });
  observer.observe(document.body, { childList: true, subtree: true });
  setTimeout(triggerIfNeeded, 300);
})();











function renderBadgesShowcase(data) {
  const grid = document.getElementById("badgesGrid");
  const counter = document.getElementById("badgesEarnedCount");
  if (!grid) return;

  // The member's points come from their leaderboard row (the dashboard
  // object itself carries no points field). "Checked in" means the
  // member actually checked in to, or completed the survey for, at
  // least one session — the old pts > 0 shortcut was true for everyone
  // because of the +50 welcome points.
  const meRow = (data?.standings || []).find((s) => s.is_me);
  const pts = Number(meRow?.score ?? 50);
  const sessionsSorted = [...(data?.sessions || [])].sort(
    (a, b) => (a.session_number || 0) - (b.session_number || 0)
  );
  const checkedIn = sessionsSorted.some((s) => s.survey_done || s.checked_in);
  const hasSuccessWork = sessionsSorted.some((s) => s.successwork_done);
  // Longest run of consecutive attended sessions (survey_done flags in
  // session-number order). The old per-member survey-count field is gone
  // (Dec 6, 2026: the +25 bonus and the count were removed); the 3-Week
  // Momentum badge is a consecutive-attendance milestone, so it is
  // computed from the sessions themselves.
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
      icon: "🎟️",
      title: "First Stamp",
      tag: "Onboarding",
      desc: "Check in to your very first Masterclass session.",
      unlocked: checkedIn
    },
    {
      id: "century-club",
      icon: "💯",
      title: "100-Point Club",
      tag: "Milestone",
      desc: "Reach 100 cumulative points in the current Masterclass.",
      unlocked: pts >= 100
    },
    {
      id: "successwork-pro",
      icon: "⚡",
      title: "SuccessWork Executor",
      tag: "100–150 pts / wk",
      desc: "Submit SuccessWork to earn execution points (and capture +50 bonus pts when on time).",
      unlocked: hasSuccessWork
    },
    {
      id: "momentum-3week",
      icon: "🔥",
      title: "3-Week Momentum",
      tag: "Consistency",
      desc: "Attend and check in for 3 consecutive Masterclass sessions.",
      unlocked: bestRun >= 3
    },
    {
      id: "weekly-top-executor",
      icon: "🏅",
      title: "Weekly Top Executor",
      tag: "Workshop Spotlight",
      desc: "Recognized at a workshop for leading weekly execution points.",
      unlocked: false,
      comingSoon: true
    },
    {
      id: "most-improved",
      icon: "🚀",
      title: "Most Improved (Weeks 5–8)",
      tag: "Comeback Award",
      desc: "Biggest second-half surge in attendance and SuccessWork.",
      unlocked: false,
      comingSoon: true
    },
    {
      id: "breakout-champion",
      icon: "🤝",
      title: "Top Breakout Group",
      tag: "Team Award",
      desc: "Member of the highest-executing peer breakout group.",
      unlocked: false,
      comingSoon: true
    },
    {
      id: "golden-passport",
      icon: "🏆",
      title: "Golden Passport",
      tag: "Grand Finale",
      desc: "Masterclass finale winner—awarded at the end of the cohort.",
      unlocked: false,
      comingSoon: true
    }
  ];

  const unlockedCount = catalog.filter(b => b.unlocked).length;
  if (counter) counter.textContent = `${unlockedCount} / ${catalog.length} Unlocked`;

  grid.innerHTML = catalog.map(b => `
    <div class="rounded-2xl border p-4 flex flex-col justify-between transition ${
      b.unlocked
        ? "border-amber-300 bg-amber-50/50 dark:border-amber-700/60 dark:bg-amber-950/20 shadow-sm"
        : "border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 opacity-85"
    }">
      <div>
        <div class="flex items-center justify-between gap-2 mb-3">
          <div class="w-11 h-11 rounded-xl flex items-center justify-center text-2xl ${
            b.unlocked ? "bg-amber-100 dark:bg-amber-900/50" : "bg-slate-200/70 dark:bg-slate-800 grayscale"
          }">${b.icon}</div>
          <span class="text-[10px] font-extrabold uppercase tracking-wide px-2.5 py-1 rounded-full ${
            b.unlocked
              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
              : "bg-slate-200/80 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
          }">${b.unlocked ? "Unlocked" : b.tag}</span>
        </div>
        <h3 class="text-sm font-extrabold text-slate-900 dark:text-white">${b.title}</h3>
        <p class="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">${b.desc}</p>
      </div>
      <div class="mt-4 pt-2.5 border-t border-slate-200/70 dark:border-slate-800 text-[11px] font-semibold ${
        b.unlocked ? "text-amber-700 dark:text-amber-400" : "text-slate-400"
      }">
        ${b.unlocked ? "Earned & displayed on your Passport" : b.comingSoon ? "Award rules coming soon" : "Not yet unlocked"}
      </div>
    </div>
  `).join("");
}


// Client-side image compression (<60KB WebP) + Headshot & Company Logo uploader in Profile
(function initMemberBrandingUploader() {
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

  function ensureBrandingCard() {
    const settingsPanel = document.getElementById("settingsPanel");
    if (!settingsPanel || document.getElementById("memberBrandingCard")) return;

    const card = document.createElement("div");
    card.id = "memberBrandingCard";
    card.className = "mt-6 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 max-w-xl space-y-4";
    card.innerHTML = `
      <div>
        <h3 class="text-base font-extrabold">Profile Photo &amp; Company Logo</h3>
        <p class="text-xs text-slate-500 mt-1">Upload your headshot and company logo to display alongside your name on the cohort leaderboard.</p>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div class="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
          <div class="text-xs font-extrabold">Founder Headshot</div>
          <img id="previewAvatarImg" src="" alt="Headshot preview" class="hidden w-14 h-14 rounded-full object-cover border border-slate-300" />
          <input type="file" id="uploadAvatarInput" accept="image/*" class="block w-full text-xs text-slate-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-slate-100 file:text-slate-800 hover:file:bg-slate-200 cursor-pointer" />
        </div>
        <div class="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
          <div class="text-xs font-extrabold">Company Logo</div>
          <img id="previewLogoImg" src="" alt="Logo preview" class="hidden w-14 h-14 rounded-lg object-contain bg-white border border-slate-300 p-1" />
          <input type="file" id="uploadLogoInput" accept="image/*" class="block w-full text-xs text-slate-500 file:mr-2 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-bold file:bg-slate-100 file:text-slate-800 hover:file:bg-slate-200 cursor-pointer" />
        </div>
      </div>
      <div>
        <label class="block text-xs font-bold mb-1">Company Name</label>
        <input type="text" id="brandingCompanyInput" placeholder="e.g., Acme Solutions LLC" class="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
      </div>
      <button type="button" id="saveBrandingBtn" class="px-4 py-2.5 rounded-xl bg-brand-charcoal dark:bg-amber-600 text-white text-xs font-extrabold hover:opacity-95 transition">Save Photo &amp; Logo</button>
    `;

    settingsPanel.appendChild(card);

    document.getElementById("saveBrandingBtn")?.addEventListener("click", async () => {
      const btn = document.getElementById("saveBrandingBtn");
      const { data: { user } } = await supabase.auth.getUser();
      const uid = user?.id || window.currentUserProfile?.id;
      if (!uid) {
        showToast("Please sign in again to upload images.", true);
        return;
      }

      btn.disabled = true;
      btn.textContent = "Uploading...";
      try {
        let avatarUrl = null;
        let logoUrl = null;

        const avatarFile = document.getElementById("uploadAvatarInput")?.files?.[0];
        if (avatarFile) {
          const compressed = await compressImageToBlob(avatarFile, 256);
          const path = `headshots/${uid}-${Date.now()}.webp`;
          const { error: upErr } = await supabase.storage.from("member-branding").upload(path, compressed, { contentType: "image/webp", upsert: true });
          if (upErr) throw upErr;
          avatarUrl = supabase.storage.from("member-branding").getPublicUrl(path).data.publicUrl;
          const prev = document.getElementById("previewAvatarImg");
          if (prev) { prev.src = avatarUrl; prev.classList.remove("hidden"); }
        }

        const logoFile = document.getElementById("uploadLogoInput")?.files?.[0];
        if (logoFile) {
          const compressed = await compressImageToBlob(logoFile, 256);
          const path = `logos/${uid}-${Date.now()}.webp`;
          const { error: upErr } = await supabase.storage.from("member-branding").upload(path, compressed, { contentType: "image/webp", upsert: true });
          if (upErr) throw upErr;
          logoUrl = supabase.storage.from("member-branding").getPublicUrl(path).data.publicUrl;
          const prev = document.getElementById("previewLogoImg");
          if (prev) { prev.src = logoUrl; prev.classList.remove("hidden"); }
        }

        const companyName = document.getElementById("brandingCompanyInput")?.value || null;
        const { error: rpcErr } = await supabase.rpc("update_member_branding", {
          p_user_id: uid,
          p_avatar_url: avatarUrl,
          p_logo_url: logoUrl,
          p_company_name: companyName
        });
        if (rpcErr) throw rpcErr;

        showToast("Headshot & Company Logo saved!");
        await loadAuthenticatedDashboard();
      } catch (err) {
        showToast(err.message || "Could not save profile branding.", true);
      } finally {
        btn.disabled = false;
        btn.textContent = "Save Photo & Logo";
      }
    });
  }

  const obs = new MutationObserver(() => ensureBrandingCard());
  obs.observe(document.body, { childList: true, subtree: true });
  setTimeout(ensureBrandingCard, 600);
})();


// User & Admin SuccessWork File Viewer + Leaderboard Avatar Fallback
(function initSuccessWorkFileAccess() {
  // Enhance openSuccessWorkModal to show user's existing submission & signed file download link
  const origOpenSuccessWorkModal = window.openSuccessWorkModal;
  if (typeof origOpenSuccessWorkModal === "function") {
    window.openSuccessWorkModal = async function(s) {
      origOpenSuccessWorkModal(s);
      const promptBox = document.getElementById("swModalPrompt");
      if (!promptBox || !s?.id) return;

      let prevBox = document.getElementById("myPrevSuccessWorkBox");
      if (!prevBox) {
        prevBox = document.createElement("div");
        prevBox.id = "myPrevSuccessWorkBox";
        promptBox.insertAdjacentElement("afterend", prevBox);
      }
      prevBox.className = "hidden";
      prevBox.innerHTML = "";

      try {
        const { data: sub } = await supabase.rpc("get_my_session_successwork", { p_session_id: s.id });
        if (sub && sub.id) {
          const notes = sub.notes || sub.submission_text || sub.response_text || "";
          const path = sub.storage_path || sub.file_path || sub.attachment_path || "";
          let downloadHtml = "";
          if (path) {
            const { data: signed } = await supabase.storage.from("cohort-successwork").createSignedUrl(path, 3600);
            if (signed?.signedUrl) {
              const fileName = path.split("/").pop();
              downloadHtml = `<a href="${escapeHtml(signed.signedUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300 underline mt-1.5">View / Download Uploaded File (${escapeHtml(fileName)})</a>`;
            }
          }
          prevBox.className = "p-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 space-y-1";
          prevBox.innerHTML = `
            <div class="text-[11px] font-extrabold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">Your Submitted SuccessWork</div>
            ${notes ? `<p class="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line">${escapeHtml(notes)}</p>` : ""}
            ${downloadHtml}
          `;
        }
      } catch (_err) {}
    };
  }

  // Add "Review SuccessWork" button next to Reload Users in Admin Inspector
  function ensureAdminSuccessWorkButton() {
    const reloadBtn = document.getElementById("reloadAdminRosterBtn");
    if (!reloadBtn || document.getElementById("adminReviewSwBtn")) return;

    const btn = document.createElement("button");
    btn.type = "button";
    btn.id = "adminReviewSwBtn";
    btn.className = "px-3.5 py-2 rounded-xl text-xs font-extrabold border border-amber-500 text-amber-800 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 hover:bg-amber-100 transition";
    btn.textContent = "Review SuccessWork";
    btn.addEventListener("click", openAdminSuccessWorkModal);
    reloadBtn.insertAdjacentElement("afterend", btn);
  }

  async function openAdminSuccessWorkModal() {
    let modal = document.getElementById("adminSwReviewModal");
    if (!modal) {
      modal = document.createElement("div");
      modal.id = "adminSwReviewModal";
      modal.className = "fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center overflow-y-auto p-4";
      document.body.appendChild(modal);
    }
    modal.classList.remove("hidden");
  wireModalDismiss(modal);
    modal.innerHTML = `
      <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl overflow-hidden">
        <div class="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div class="min-w-0">
            <h3 class="text-base font-extrabold">Cohort SuccessWork Submissions</h3>
            <p class="text-xs text-slate-500">Review member action-plan notes and download attached PDFs or images.</p>
          </div>
          <button type="button" id="closeAdminSwModalBtn" class="shrink-0 text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700">Close</button>
        </div>
        <div id="adminSwListBody" class="p-6 overflow-y-auto space-y-3 text-xs">Loading submissions...</div>
      </div>
    `;
    document.getElementById("closeAdminSwModalBtn")?.addEventListener("click", () => modal.classList.add("hidden"));

    const body = document.getElementById("adminSwListBody");
    const { data, error } = await supabase.rpc("admin_list_successwork_submissions");
    if (error) {
      body.innerHTML = `<p class="text-red-600 font-semibold">${escapeHtml(error.message)}</p>`;
      return;
    }
    if (!data || !data.length) {
      body.innerHTML = `<p class="text-slate-500">No SuccessWork submissions yet.</p>`;
      return;
    }

    const rowsHtml = await Promise.all(data.map(async (item) => {
      let fileLinkHtml = "";
      if (item.storage_path) {
        const { data: signed } = await supabase.storage.from("cohort-successwork").createSignedUrl(item.storage_path, 3600);
        if (signed?.signedUrl) {
          const fname = item.storage_path.split("/").pop();
          fileLinkHtml = `<a href="${escapeHtml(signed.signedUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 font-extrabold text-amber-700 dark:text-amber-400 underline">Download Attachment (${escapeHtml(fname)})</a>`;
        }
      }
      return `
        <div class="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 space-y-1.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="font-extrabold text-sm text-slate-900 dark:text-white">${escapeHtml(item.public_alias)} <span class="text-xs font-normal text-slate-500">(${escapeHtml(item.email)})</span></span>
            <span class="text-[11px] text-slate-400">${new Date(item.submitted_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>
          </div>
          <div class="text-[11px] font-bold text-amber-700 dark:text-amber-400">${escapeHtml(item.session_title)}</div>
          ${item.notes ? `<p class="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line">${escapeHtml(item.notes)}</p>` : ""}
          ${fileLinkHtml ? `<div>${fileLinkHtml}</div>` : ""}
        </div>
      `;
    }));

    body.innerHTML = rowsHtml.join("");
  }

  const obs = new MutationObserver(() => ensureAdminSuccessWorkButton());
  obs.observe(document.body, { childList: true, subtree: true });
  setTimeout(ensureAdminSuccessWorkButton, 600);
})();
