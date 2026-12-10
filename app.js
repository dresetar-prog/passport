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
} from "./session-window.min.js";

const SUPABASE_URL = "https://fswpydvpmymyfwehzjqp.supabase.co";
const SUPABASE_ANON_KEY = "sb_publishable_mDpYRihDcJ9keIYhTObjvw_ABM2DjTp";

let supabase = null;
let supabaseInitPromise = null;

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

let dashboardState = null;
let adminShowAll = false;
let adminTrackFilter = "ALL";
let knowledgeEntries = null;
let adminModulePromise = null;

function getAdminModule() {
  if (!adminModulePromise) {
    adminModulePromise = import("./admin.min.js");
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
  } catch (e) {
    return "America/Los_Angeles";
  }
}

function getSuccessWorkDueLabel(session) {
  const baseDate = session.next_starts_at
    ? new Date(new Date(session.next_starts_at).getTime() - 24 * 60 * 60 * 1000)
    : new Date(new Date(session.starts_at).getTime() + 6 * 24 * 60 * 60 * 1000);
  const datePart = formatShortDatePT(baseDate);
  const tzAbbr = programTzAbbreviation(baseDate);
  return `Due ${datePart} at 9:00 PM ${tzAbbr}`;
}

const PROGRAM_SMS_DIGITS = "5044086299";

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
  toast.textContent = message;
  toast.className = `fixed top-20 left-4 right-4 sm:left-auto sm:right-4 z-50 sm:max-w-sm text-sm px-4 py-3 rounded-xl shadow-lg border transition-all ${
    isError ? "bg-red-900 text-white border-red-700" : "bg-brand-charcoal dark:bg-slate-800 text-white border-slate-700"
  }`;
  toast.classList.remove("hidden");
  setTimeout(() => toast.classList.add("hidden"), 4500);
}

const PUBLIC_LB_CACHE_KEY = "ff_public_lb_mc5_v1";
const PUBLIC_LB_CACHE_TTL_MS = 60 * 1000;

function renderPublicLeaderboardRows(container, rows) {
  if (!rows || !rows.length) {
    container.innerHTML = `<p class="text-xs text-slate-600 dark:text-slate-400 py-4">No cohort standings posted yet.</p>`;
    return;
  }
  let visibleCount = 25;
  const paint = () => {
    const slice = rows.slice(0, visibleCount);
    container.innerHTML = slice.map(row => `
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
    `).join("") + (visibleCount < rows.length
      ? `<div class="py-3 text-center"><button type="button" id="pubLbShowMoreBtn" class="text-xs font-bold text-amber-700 dark:text-amber-400 hover:underline">Show More (${rows.length - visibleCount} remaining)</button></div>`
      : "");

    document.getElementById("pubLbShowMoreBtn")?.addEventListener("click", () => {
      visibleCount += 25;
      paint();
    });
  };
  paint();
}

async function loadPublicLeaderboard() {
  const listEl = document.getElementById("publicLeaderboardList");
  if (!listEl) return;

  const getName = (r) => r.public_alias || r.alias || r.company_name || r.display_name || r.name || "Member";
  const getPts  = (r) => Number(r.total_points ?? r.points ?? r.period_points ?? r.score ?? 0);

  const renderRows = (rows) => {
    if (!rows || rows.length === 0) {
      listEl.innerHTML = `<div class="py-4 text-xs text-slate-600 dark:text-slate-400">Standings will appear once cohort sessions begin.</div>`;
      return;
    }
    const sorted = [...rows].sort((a, b) => getPts(b) - getPts(a) || String(getName(a)).localeCompare(String(getName(b))));
    listEl.innerHTML = sorted.map((r, idx) => {
      const rank = idx + 1;
      const medal = rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : `#${rank}`;
      return `
        <div class="py-3 flex items-center justify-between gap-3">
          <div class="flex items-center gap-3 min-w-0">
            <span class="w-7 text-xs font-extrabold text-amber-700 dark:text-amber-400 shrink-0">${medal}</span>
            <span class="text-xs sm:text-sm font-bold text-brand-charcoal dark:text-white truncate">${escapeHtml(getName(r))}</span>
          </div>
          <span class="text-xs font-extrabold tabular-nums text-slate-700 dark:text-slate-300 shrink-0">${getPts(r).toLocaleString()} pts</span>
        </div>
      `;
    }).join("");
  };

  try {
    const restRes = await fetch("https://fswpydvpmymyfwehzjqp.supabase.co/rest/v1/public_leaderboard?select=*&limit=50", {
      headers: { apikey: "sb_publishable_mDpYRihDcJ9keIYhTObjvw_ABM2DjTp", Authorization: "Bearer sb_publishable_mDpYRihDcJ9keIYhTObjvw_ABM2DjTp" }
    });
    if (restRes.ok) {
      const rows = await restRes.json();
      if (Array.isArray(rows) && rows.length > 0 && (rows[0].public_alias || rows[0].alias || rows[0].company_name)) {
        renderRows(rows);
        return;
      }
    }
    // Fallback to get_track_leaderboard RPC if public_leaderboard masks names
    const rpcRes = await fetch("https://fswpydvpmymyfwehzjqp.supabase.co/rest/v1/rpc/get_track_leaderboard", {
      method: "POST",
      headers: {
        apikey: "sb_publishable_mDpYRihDcJ9keIYhTObjvw_ABM2DjTp",
        Authorization: "Bearer sb_publishable_mDpYRihDcJ9keIYhTObjvw_ABM2DjTp",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ p_track_label: "Masterclass 5" })
    });
    if (rpcRes.ok) {
      const rpcRows = await rpcRes.json();
      if (Array.isArray(rpcRows) && rpcRows.length > 0) {
        renderRows(rpcRows);
        return;
      }
    }
  } catch (_) {}

  renderRows([]);
}

document.addEventListener("DOMContentLoaded", async () => {
  setupTabsAndModals();
  setupKnowledgeChatWidget();
  wireModalDismiss(document.getElementById("surveyModal"));
  wireModalDismiss(document.getElementById("successWorkModal"));

  document.getElementById("logoutBtn").addEventListener("click", async () => {
    try { sessionStorage.removeItem(PUBLIC_LB_CACHE_KEY); } catch (_e) {}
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

  (await ensureSupabase()).auth.onAuthStateChange(async (_event, session) => {
    if (session?.user) {
      await loadAuthenticatedDashboard();
    } else {
      await loadPublicLeaderboard();
    }
  });
});

async function handleLiveCheckIn(sessionId, silent = false) {
  await ensureSupabase();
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

function organizeProfileTabAccordions() {
  const smsForm = document.getElementById("smsPrefsForm");
  const panel = smsForm ? smsForm.closest("section.dash-panel, section[id$='Panel']") : document.getElementById("settingsPanel");
  if (!panel) return;

  if (!panel.dataset.observerAttached) {
    panel.dataset.observerAttached = "1";
    const obs = new MutationObserver(() => {
      if (!panel.dataset.organizing) organizeProfileTabAccordions();
    });
    obs.observe(panel, { childList: true, subtree: true });
  }

  let wrapper = panel.querySelector(":scope > .profile-accordions-wrap");

  const candidateCards = Array.from(panel.children).filter(el => {
    if (
      el.tagName !== "DIV" ||
      el.classList.contains("profile-accordions-wrap") ||
      el.classList.contains("profile-accordion-item") ||
      el.dataset.accordionWrapped === "1"
    ) {
      return false;
    }
    const h = el.querySelector("h3");
    if (!h) return false;
    const t = (h.textContent || "").toLowerCase();
    return (
      t.includes("program messages") ||
      t.includes("sms notification") ||
      t.includes("pin settings") ||
      t.includes("profile photo")
    );
  });

  if (candidateCards.length === 0) {
    if (typeof enhanceProfileSavedStates === "function") enhanceProfileSavedStates();
    return;
  }
  panel.dataset.organizing = "1";

  try {
    if (!wrapper) {
      wrapper = document.createElement("div");
      wrapper.className = "profile-accordions-wrap space-y-3";
      panel.prepend(wrapper);
    }

    const getCardMeta = (cardEl) => {
      const hText = (cardEl.querySelector("h3")?.textContent || "").toLowerCase();
      if (hText.includes("sms notification") || (smsForm && cardEl.contains(smsForm))) {
        const isOn = document.getElementById("prefSmsOptIn")?.checked;
        return {
          key: "sms",
          order: 3,
          title: "SMS Session Reminders",
          subtitle: "Manage text alerts for classes and deadlines.",
          badge: isOn ? "SMS On" : "SMS Off",
          badgeClass: isOn
            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
            : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400",
          defaultOpen: false
        };
      }
      if (hText.includes("program messages")) {
        const hasNone = (cardEl.textContent || "").toLowerCase().includes("no direct messages");
        return {
          key: "messages",
          order: 1,
          title: "Program Messages",
          subtitle: "View coordinator notes and cohort announcements.",
          badge: hasNone ? "No Messages" : "Messages",
          badgeClass: hasNone
            ? "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
            : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300",
          defaultOpen: false
        };
      }
      if (hText.includes("profile photo") || hText.includes("company logo")) {
        return {
          key: "branding",
          order: 2,
          title: "Leaderboard Profile",
          subtitle: "Manage your company name, headshot, and logo.",
          badge: "Public Standings",
          badgeClass: "bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300",
          defaultOpen: false
        };
      }
      return {
        key: "pin",
        order: 4,
        title: "Sign-In PIN & Security",
        subtitle: "Update your 4-digit sign-in PIN.",
        badge: "PIN Set ✓",
        badgeClass: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300",
        defaultOpen: false
      };
    };

    candidateCards.forEach(el => {
      const meta = getCardMeta(el);
      if (wrapper.querySelector(`[data-accordion-key="${meta.key}"]`)) {
        el.remove();
        return;
      }

      el.dataset.accordionWrapped = "1";

      const accordion = document.createElement("div");
      accordion.dataset.accordionKey = meta.key;
      accordion.dataset.sortOrder = String(meta.order);
      accordion.className = "profile-accordion-item bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs transition";

      const innerHeading = el.querySelector("h3");
      if (innerHeading) innerHeading.remove();

      el.className = "p-5 pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4";
      Array.from(el.querySelectorAll("div")).forEach(d => {
        if (d.classList.contains("rounded-2xl") || d.classList.contains("border")) {
          d.classList.remove("border", "border-slate-200", "dark:border-slate-800", "bg-white", "dark:bg-slate-900", "p-5", "sm:p-6");
        }
      });
      if (!meta.defaultOpen) el.classList.add("hidden");

      const badgeHtml = meta.badge
        ? `<span class="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full shrink-0 ${meta.badgeClass}">${escapeHtml(meta.badge)}</span>`
        : "";

      const headerBtn = document.createElement("button");
      headerBtn.type = "button";
      headerBtn.setAttribute("aria-expanded", meta.defaultOpen ? "true" : "false");
      headerBtn.className = "profile-accordion-header w-full px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/50 transition";
      headerBtn.innerHTML = `
        <div class="min-w-0 space-y-0.5">
          <div class="text-sm sm:text-base font-extrabold text-brand-charcoal dark:text-white">${escapeHtml(meta.title)}</div>
          <div class="text-xs text-slate-600 dark:text-slate-400">${escapeHtml(meta.subtitle)}</div>
        </div>
        <div class="flex items-center gap-2.5 shrink-0">
          ${badgeHtml}
          <span class="profile-chev text-xs font-extrabold text-slate-500 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800">${meta.defaultOpen ? "Hide ▲" : "Open ▼"}</span>
        </div>
      `;

      const chev = headerBtn.querySelector(".profile-chev");
      headerBtn.addEventListener("click", () => {
        const willOpen = el.classList.contains("hidden");
        el.classList.toggle("hidden", !willOpen);
        headerBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");
        if (chev) chev.textContent = willOpen ? "Hide ▲" : "Open ▼";
      });

      accordion.appendChild(headerBtn);
      accordion.appendChild(el);
      wrapper.appendChild(accordion);
    });

    const sortedAccordions = Array.from(wrapper.children).sort(
      (a, b) => Number(a.dataset.sortOrder || 9) - Number(b.dataset.sortOrder || 9)
    );
    sortedAccordions.forEach(node => wrapper.appendChild(node));
  } finally {
    delete panel.dataset.organizing;
    if (typeof enhanceProfileSavedStates === "function") enhanceProfileSavedStates();
  }
}

async function enhanceProfileSavedStates() {
  const brandingAcc = document.querySelector("[data-accordion-key='branding']");
  const saveBrandingBtn = document.getElementById("saveBrandingBtn");
  const brandingInput = document.getElementById("brandingCompanyInput");

  // Resolve saved company name from profile object, input, or header @Alias badge
  const navAliasText = (document.getElementById("navAliasBadge")?.textContent || "").replace(/^@/, "").trim();
  const profile = window.currentUserProfile || {};
  let avatarUrl = profile.avatar_url || document.getElementById("previewAvatarImg")?.getAttribute("src") || "";
  let logoUrl = profile.company_logo_url || profile.logo_url || document.getElementById("previewLogoImg")?.getAttribute("src") || "";
  let companyName = (profile.public_alias || profile.company_name || brandingInput?.value || navAliasText || "").trim();

  // If avatar/logo URLs are not yet in memory, check user metadata / public leaderboard view
  if ((!avatarUrl || !logoUrl) && typeof supabase !== "undefined") {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        avatarUrl = avatarUrl || user.user_metadata?.avatar_url || "";
        logoUrl = logoUrl || user.user_metadata?.company_logo_url || user.user_metadata?.logo_url || "";
        companyName = companyName || user.user_metadata?.public_alias || "";
        if (!avatarUrl || !logoUrl) {
          const { data: lbRows } = await supabase.from("public_leaderboard").select("*").limit(50);
          const mine = (lbRows || []).find(r =>
            r.id === user.id ||
            (companyName && (r.public_alias === companyName || r.alias === companyName || r.company_name === companyName))
          );
          if (mine) {
            avatarUrl = avatarUrl || mine.avatar_url || "";
            logoUrl = logoUrl || mine.company_logo_url || mine.logo_url || "";
          }
        }
      }
    } catch (_) {}
  }

  if (brandingInput && companyName && !brandingInput.value) {
    brandingInput.value = companyName;
  }

  const hasSavedBranding = Boolean(avatarUrl || logoUrl || (companyName && companyName !== "Member"));

  if (brandingAcc && hasSavedBranding) {
    const pill = brandingAcc.querySelector(".profile-accordion-header span.rounded-full");
    if (pill) {
      pill.textContent = "Saved ✓";
      pill.className = "text-[11px] font-extrabold px-2.5 py-0.5 rounded-full shrink-0 bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300";
    }
  }

  if (saveBrandingBtn && hasSavedBranding) {
    const brandingBody = saveBrandingBtn.closest("[data-accordion-wrapped='1']");
    if (brandingBody && !brandingBody.dataset.savedViewInit) {
      brandingBody.dataset.savedViewInit = "1";

      const editWrap = document.createElement("div");
      editWrap.className = "branding-edit-fields hidden space-y-4";
      Array.from(brandingBody.children).forEach(ch => editWrap.appendChild(ch));

      const summaryWrap = document.createElement("div");
      summaryWrap.className = "branding-saved-summary space-y-4";
      summaryWrap.innerHTML = `
        <div class="flex flex-wrap items-center gap-4 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
          ${avatarUrl ? `<div class="flex items-center gap-2.5"><img src="${escapeHtml(avatarUrl)}" alt="Founder Headshot" class="w-12 h-12 rounded-full object-cover border border-slate-300 dark:border-slate-600" /><div><div class="text-[11px] font-bold text-slate-500 dark:text-slate-400">Headshot</div><div class="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">Saved ✓</div></div></div>` : ""}
          ${logoUrl ? `<div class="flex items-center gap-2.5"><img src="${escapeHtml(logoUrl)}" alt="Company Logo" class="w-12 h-12 rounded-xl object-contain bg-white p-1 border border-slate-300 dark:border-slate-600" /><div><div class="text-[11px] font-bold text-slate-500 dark:text-slate-400">Company Logo</div><div class="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">Saved ✓</div></div></div>` : ""}
          ${companyName ? `<div class="min-w-0"><div class="text-[11px] font-bold text-slate-500 dark:text-slate-400">Company Name</div><div class="text-sm font-extrabold text-brand-charcoal dark:text-white truncate">${escapeHtml(companyName)}</div></div>` : ""}
        </div>
        <div>
          <button type="button" class="toggle-branding-edit-btn px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-extrabold hover:bg-slate-50 dark:hover:bg-slate-700 transition">
            Update
          </button>
        </div>
      `;

      const cancelEditBtn = document.createElement("button");
      cancelEditBtn.type = "button";
      cancelEditBtn.className = "ml-2 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition";
      cancelEditBtn.textContent = "Cancel";
      saveBrandingBtn.insertAdjacentElement("afterend", cancelEditBtn);

      summaryWrap.querySelector(".toggle-branding-edit-btn")?.addEventListener("click", () => {
        summaryWrap.classList.add("hidden");
        editWrap.classList.remove("hidden");
      });
      cancelEditBtn.addEventListener("click", () => {
        editWrap.classList.add("hidden");
        summaryWrap.classList.remove("hidden");
      });

      brandingBody.appendChild(summaryWrap);
      brandingBody.appendChild(editWrap);
    }
  }

  // PIN Saved Summary + Update toggle
  const pinAcc = document.querySelector("[data-accordion-key='pin']");
  if (pinAcc) {
    const pill = pinAcc.querySelector(".profile-accordion-header span.rounded-full");
    if (pill) {
      pill.textContent = "PIN Set ✓";
      pill.className = "text-[11px] font-extrabold px-2.5 py-0.5 rounded-full shrink-0 bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300";
    }
    const pinBody = pinAcc.querySelector("[data-accordion-wrapped='1']");
    const pinForm = pinBody?.querySelector("form, div");
    if (pinBody && pinForm && !pinBody.dataset.pinSavedInit) {
      pinBody.dataset.pinSavedInit = "1";
      pinForm.classList.add("hidden");

      const pinSummary = document.createElement("div");
      pinSummary.className = "flex flex-wrap items-center justify-between gap-3";
      pinSummary.innerHTML = `
        <div class="text-xs text-slate-600 dark:text-slate-300">
          Your 4-digit PIN (<span class="font-mono tracking-widest">••••</span>) is active.
        </div>
        <button type="button" class="toggle-pin-edit-btn px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-extrabold hover:bg-slate-50 dark:hover:bg-slate-700 transition">
          Update
        </button>
      `;
      pinSummary.querySelector(".toggle-pin-edit-btn")?.addEventListener("click", () => {
        pinSummary.classList.add("hidden");
        pinForm.classList.remove("hidden");
        pinForm.querySelector("input")?.focus();
      });
      pinBody.prepend(pinSummary);
    }
  }
}

(function wireProfileAccordionsAuto() {
  const attach = () => {
    const panel = document.getElementById("settingsPanel");
    if (!panel) return;
    organizeProfileTabAccordions();
    const visObs = new MutationObserver(() => {
      if (!panel.classList.contains("hidden")) {
        organizeProfileTabAccordions();
      }
    });
    visObs.observe(panel, { attributes: true, attributeFilter: ["class"], childList: true });
  };
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", attach);
  } else {
    attach();
  }
})();