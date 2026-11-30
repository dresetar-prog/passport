/**
 * PASSPORT COMMUNITY - FRONTEND CONTROLLER
 * Founders First CDC (passport.foundersfirstcdc.org)
 */

const API_URL = "https://script.google.com/macros/s/AKfycbxzD4yWphUkEKSerLxNRayU7ceFfE5bYRJrHcVvKBd9Tz5AKYNN2zAJNnbcaPvKrCzsRw/exec";
const STORAGE_KEY = "ffcdc_passport_user_v1";

let currentUser = null;
let dashboardCache = null;
let activeTrackFilter = "ALL";
let previewUnlockAll = false;

document.addEventListener("DOMContentLoaded", () => {
  setupAuthTabs();
  setupForms();
  setupDashboardTabs();
  setupSessionControlsAndModals();

  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) {
    try {
      currentUser = JSON.parse(saved);
      showDashboard();
    } catch (e) {
      localStorage.removeItem(STORAGE_KEY);
    }
  }
});

async function callApi(payload) {
  const response = await fetch(API_URL, {
    method: "POST",
    redirect: "follow",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload)
  });
  return await response.json();
}

function showToast(message, isError = false) {
  const toast = document.getElementById("toastBanner");
  toast.textContent = message;
  toast.className = `fixed top-20 right-4 z-50 max-w-sm text-sm px-4 py-3 rounded-xl shadow-lg border transition-all ${
    isError
      ? "bg-red-900 text-white border-red-700"
      : "bg-brand-charcoal text-white border-slate-700"
  }`;
  toast.classList.remove("hidden");
  setTimeout(() => toast.classList.add("hidden"), 4500);
}

function setupAuthTabs() {
  const tabLoginBtn = document.getElementById("tabLoginBtn");
  const tabRegisterBtn = document.getElementById("tabRegisterBtn");
  const loginForm = document.getElementById("loginForm");
  const registerForm = document.getElementById("registerForm");

  tabLoginBtn.addEventListener("click", () => {
    loginForm.classList.remove("hidden");
    registerForm.classList.add("hidden");
    tabLoginBtn.className = "flex-1 py-2 text-sm font-bold rounded-lg bg-white text-brand-charcoal shadow-sm transition";
    tabRegisterBtn.className = "flex-1 py-2 text-sm font-semibold rounded-lg text-slate-600 hover:text-brand-charcoal transition";
  });

  tabRegisterBtn.addEventListener("click", () => {
    registerForm.classList.remove("hidden");
    loginForm.classList.add("hidden");
    tabRegisterBtn.className = "flex-1 py-2 text-sm font-bold rounded-lg bg-white text-brand-charcoal shadow-sm transition";
    tabLoginBtn.className = "flex-1 py-2 text-sm font-semibold rounded-lg text-slate-600 hover:text-brand-charcoal transition";
  });

  const regSmsOptIn = document.getElementById("regSmsOptIn");
  const regSmsFields = document.getElementById("regSmsFields");
  regSmsOptIn.addEventListener("change", () => {
    regSmsFields.classList.toggle("hidden", !regSmsOptIn.checked);
  });
}

function setupForms() {
  document.getElementById("loginForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("loginSubmitBtn");
    btn.disabled = true;
    btn.textContent = "Signing in...";

    try {
      const res = await callApi({
        action: "login",
        email: document.getElementById("loginEmail").value,
        pin: document.getElementById("loginPin").value
      });

      if (!res.ok) {
        showToast(res.error || "Login failed.", true);
      } else {
        currentUser = res.user;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(currentUser));
        showToast(`Welcome back, ${currentUser.fullName}!`);
        showDashboard();
      }
    } catch (err) {
      showToast("Network error connecting to Passport server.", true);
    } finally {
      btn.disabled = false;
      btn.textContent = "Enter Passport Portal";
    }
  });

  document.getElementById("registerForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("registerSubmitBtn");
    btn.disabled = true;
    btn.textContent = "Creating your account...";

    try {
      const res = await callApi({
        action: "register",
        fullName: document.getElementById("regFullName").value,
        businessName: document.getElementById("regBusinessName").value,
        email: document.getElementById("regEmail").value,
        pin: document.getElementById("regPin").value,
        smsOptIn: document.getElementById("regSmsOptIn").checked,
        phoneNumber: document.getElementById("regPhone").value,
        carrier: document.getElementById("regCarrier").value
      });

      if (!res.ok) {
        showToast(res.error || "Registration failed.", true);
      } else {
        currentUser = res.user;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(currentUser));
        showToast("Account created! Confirmation email sent (+50 pts).");
        showDashboard();
      }
    } catch (err) {
      showToast("Network error creating account.", true);
    } finally {
      btn.disabled = false;
      btn.textContent = "Create Account & Earn +50 Welcome Points";
    }
  });

  document.getElementById("logoutBtn").addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY);
    currentUser = null;
    dashboardCache = null;
    document.getElementById("dashboardView").classList.add("hidden");
    document.getElementById("navUserControls").classList.add("hidden");
    document.getElementById("authView").classList.remove("hidden");
    showToast("Signed out safely.");
  });

  document.getElementById("smsPrefsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!currentUser) return;
    try {
      const res = await callApi({
        action: "updateSmsPrefs",
        email: currentUser.email,
        smsOptIn: document.getElementById("prefSmsOptIn").checked,
        phoneNumber: document.getElementById("prefPhone").value,
        carrier: document.getElementById("prefCarrier").value
      });
      if (res.ok) {
        currentUser.smsOptIn = res.smsOptIn;
        currentUser.phoneNumber = res.phoneNumber;
        currentUser.carrier = res.carrier;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(currentUser));
        showToast("SMS preferences updated!");
      } else {
        showToast(res.error || "Could not save preferences.", true);
      }
    } catch (err) {
      showToast("Network error saving preferences.", true);
    }
  });
}

function setupDashboardTabs() {
  const buttons = document.querySelectorAll(".dash-tab-btn");
  const panels = document.querySelectorAll(".dash-panel");

  buttons.forEach(btn => {
    btn.addEventListener("click", () => {
      const targetId = btn.getAttribute("data-tab");
      buttons.forEach(b => {
        b.className = "dash-tab-btn px-4 py-2 rounded-xl text-sm font-semibold bg-white text-slate-600 border border-slate-200 hover:text-brand-charcoal";
      });
      btn.className = "dash-tab-btn px-4 py-2 rounded-xl text-sm font-bold bg-brand-charcoal text-white shadow-sm";

      panels.forEach(p => p.classList.add("hidden"));
      document.getElementById(targetId).classList.remove("hidden");
    });
  });
}

async function showDashboard() {
  document.getElementById("authView").classList.add("hidden");
  document.getElementById("dashboardView").classList.remove("hidden");
  document.getElementById("navUserControls").classList.remove("hidden");

  updateHeaderAndStats();

  document.getElementById("prefSmsOptIn").checked = currentUser.smsOptIn === "YES";
  document.getElementById("prefPhone").value = currentUser.phoneNumber || "";
  document.getElementById("prefCarrier").value = currentUser.carrier || "";

  await refreshDashboardData();
}

async function refreshDashboardData() {
  try {
    const data = await callApi({ action: "getDashboard", email: currentUser.email });
    if (data.ok) {
      dashboardCache = data;
      if (data.userStats) {
        currentUser.totalPoints = data.userStats.totalPoints;
        currentUser.streakCount = data.userStats.streakCount;
        currentUser.earnedBadges = data.userStats.earnedBadges;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(currentUser));
        updateHeaderAndStats();
      }
      renderSessions();
      document.getElementById("leaderboardContainer").textContent =
        `Connected! ${data.leaderboard.length} cohort member(s) ranked in Google Sheets (Visual chart coming in Phase 6).`;
      document.getElementById("badgesContainer").textContent =
        `Connected! ${data.badges.length} badges configured in Google Sheets (Badge showcase coming in Phase 6).`;
    }
  } catch (err) {
    showToast("Could not sync live dashboard data.", true);
  }
}

function updateHeaderAndStats() {
  document.getElementById("navUserName").textContent = currentUser.fullName;
  document.getElementById("navBusinessName").textContent = currentUser.businessName;
  document.getElementById("navPointsBadge").textContent = `${currentUser.totalPoints || 0} pts`;
  document.getElementById("navStreakBadge").textContent = `🔥 ${currentUser.streakCount || 0} streak`;

  document.getElementById("dashWelcomeTitle").textContent = `Welcome, ${currentUser.fullName}`;
  document.getElementById("dashBusinessSubtitle").textContent = `${currentUser.businessName} • ${currentUser.email}`;
  document.getElementById("statTotalPoints").textContent = currentUser.totalPoints || 0;
  document.getElementById("statStreak").textContent = currentUser.streakCount || 0;
  document.getElementById("statBadgesCount").textContent = (currentUser.earnedBadges || []).length;
}

function setupSessionControlsAndModals() {
  document.querySelectorAll(".track-filter-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      activeTrackFilter = btn.getAttribute("data-track");
      document.querySelectorAll(".track-filter-btn").forEach(b => {
        b.className = "track-filter-btn px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200";
      });
      btn.className = "track-filter-btn px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-600 text-white";
      renderSessions();
    });
  });

  document.getElementById("previewUnlockToggle").addEventListener("change", (e) => {
    previewUnlockAll = e.target.checked;
    renderSessions();
  });

  const npsGrid = document.getElementById("npsButtonGrid");
  for (let i = 0; i <= 10; i++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = i;
    btn.className = "nps-score-btn py-2 rounded-lg border border-slate-300 text-xs font-bold hover:border-amber-500 transition";
    btn.addEventListener("click", () => {
      document.getElementById("selectedNpsScore").value = i;
      document.querySelectorAll(".nps-score-btn").forEach(b => {
        b.className = "nps-score-btn py-2 rounded-lg border border-slate-300 text-xs font-bold hover:border-amber-500 transition";
      });
      btn.className = "nps-score-btn py-2 rounded-lg border-2 border-amber-600 bg-amber-600 text-white text-xs font-extrabold shadow-xs";
      validateSurveyForm();
    });
    npsGrid.appendChild(btn);
  }

  const commentInput = document.getElementById("surveyCommentInput");
  const attendanceCheck = document.getElementById("attendanceConfirmCheck");
  commentInput.addEventListener("input", validateSurveyForm);
  attendanceCheck.addEventListener("change", validateSurveyForm);

  const closeSurvey = () => document.getElementById("surveyModal").classList.add("hidden");
  document.getElementById("closeSurveyModalBtn").addEventListener("click", closeSurvey);
  document.getElementById("cancelSurveyBtn").addEventListener("click", closeSurvey);

  document.getElementById("surveySubmitForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("submitSurveyBtn");
    btn.disabled = true;
    btn.textContent = "Recording attendance...";

    try {
      const res = await callApi({
        action: "submitAttendanceSurvey",
        email: currentUser.email,
        sessionId: document.getElementById("surveySessionId").value,
        npsScore: document.getElementById("selectedNpsScore").value,
        comment: commentInput.value.trim()
      });

      if (!res.ok) {
        showToast(res.error || "Could not submit survey.", true);
      } else {
        closeSurvey();
        showToast(`Attendance & NPS recorded! +${res.pointsEarned} pts earned!`);
        await refreshDashboardData();
      }
    } catch (err) {
      showToast("Network error submitting survey.", true);
    } finally {
      btn.textContent = "Record Attendance & Earn Points";
      validateSurveyForm();
    }
  });

  const closeHw = () => document.getElementById("homeworkModal").classList.add("hidden");
  document.getElementById("closeHwModalBtn").addEventListener("click", closeHw);
  document.getElementById("cancelHwBtn").addEventListener("click", closeHw);

  document.getElementById("homeworkSubmitForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = document.getElementById("submitHwBtn");
    btn.disabled = true;
    btn.textContent = "Submitting homework...";

    try {
      const res = await callApi({
        action: "submitHomework",
        email: currentUser.email,
        sessionId: document.getElementById("hwSessionId").value,
        submissionText: document.getElementById("hwSubmissionText").value.trim()
      });

      if (!res.ok) {
        showToast(res.error || "Could not submit homework.", true);
      } else {
        closeHw();
        const bonusNote = res.onTime ? " (includes +50 On-Time Bonus!)" : "";
        showToast(`Homework submitted! +${res.pointsEarned} pts${bonusNote}`);
        await refreshDashboardData();
      }
    } catch (err) {
      showToast("Network error submitting homework.", true);
    } finally {
      btn.disabled = false;
      btn.textContent = "Submit Homework";
    }
  });
}

function validateSurveyForm() {
  const commentLen = document.getElementById("surveyCommentInput").value.trim().length;
  const counter = document.getElementById("commentCharCounter");
  const npsSelected = document.getElementById("selectedNpsScore").value !== "";
  const checked = document.getElementById("attendanceConfirmCheck").checked;
  const submitBtn = document.getElementById("submitSurveyBtn");

  counter.textContent = `${commentLen} / 34+ chars`;
  if (commentLen > 33) {
    counter.className = "text-xs font-bold text-emerald-600";
  } else {
    counter.className = "text-xs font-bold text-amber-600";
  }

  submitBtn.disabled = !(commentLen > 33 && npsSelected && checked);
}

function getCountdownLabel(dateStr) {
  const target = new Date(`${dateStr}T15:30:00-08:00`);
  const now = new Date();
  const diffMs = target - now;

  if (diffMs <= 0) return { unlockedByTime: true, label: "Live / Unlocked" };

  const days = Math.floor(diffMs / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diffMs / (1000 * 60 * 60)) % 24);
  return {
    unlockedByTime: false,
    label: days > 0 ? `Unlocks in ${days}d ${hours}h` : `Unlocks in ${hours}h`
  };
}

function renderSessions() {
  if (!dashboardCache || !dashboardCache.sessions) return;
  const container = document.getElementById("sessionsContainer");
  const completedSurveys = new Set(dashboardCache.completedSurveys || []);
  const completedHomework = new Set(dashboardCache.completedHomework || []);

  const filtered = dashboardCache.sessions.filter(s => {
    if (activeTrackFilter === "ALL") return true;
    return String(s["Event / Session Title"] || "").includes(activeTrackFilter);
  });

  container.innerHTML = "";

  filtered.forEach((session, idx) => {
    const sid = session.Session_ID;
    const title = session["Event / Session Title"];
    const dateStr = session.Date;
    const timeRange = `${session["Start Time"]} – ${session["End Time"]} PT`;
    const host = session.Assignee || "Julie Hoang";
    const prompt = session.Homework_Prompt || "Complete session action item.";

    const surveyDone = completedSurveys.has(sid);
    const hwDone = completedHomework.has(sid);

    const timeStatus = getCountdownLabel(dateStr);
    const prevSession = idx > 0 ? filtered[idx - 1] : null;
    const prereqMet = !prevSession || completedSurveys.has(prevSession.Session_ID);
    const isUnlocked = previewUnlockAll || (timeStatus.unlockedByTime && prereqMet);

    const card = document.createElement("div");
    card.className = `rounded-2xl border p-5 flex flex-col justify-between transition ${
      isUnlocked
        ? "bg-white border-slate-200 shadow-xs"
        : "bg-slate-50/80 border-slate-200/70 opacity-85"
    }`;

    let statusBadgeHtml = "";
    if (surveyDone && hwDone) {
      statusBadgeHtml = `<span class="text-[11px] font-bold bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full">✓ Completed</span>`;
    } else if (isUnlocked) {
      statusBadgeHtml = `<span class="text-[11px] font-bold bg-amber-100 text-amber-800 px-2.5 py-1 rounded-full">🔓 Open Now</span>`;
    } else if (!timeStatus.unlockedByTime) {
      statusBadgeHtml = `<span class="text-[11px] font-semibold bg-slate-200 text-slate-700 px-2.5 py-1 rounded-full">⏳ ${timeStatus.label}</span>`;
    } else {
      statusBadgeHtml = `<span class="text-[11px] font-semibold bg-slate-200 text-slate-700 px-2.5 py-1 rounded-full">🔒 Complete Prior Session</span>`;
    }

    card.innerHTML = `
      <div>
        <div class="flex items-center justify-between gap-2 mb-2">
          <span class="text-xs font-bold text-slate-500">${session.Day || "Tue"}, ${dateStr} • ${timeRange}</span>
          ${statusBadgeHtml}
        </div>
        <h3 class="text-base font-extrabold text-brand-charcoal leading-snug">${title}</h3>
        <p class="text-xs text-slate-500 mt-1">Facilitator: <strong>${host}</strong> • Location: ${session.Location || "Zoom"}</p>
        <div class="mt-3 pt-3 border-t border-slate-100">
          <p class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Action-Plan Homework</p>
          <p class="text-xs text-slate-700 mt-0.5 leading-relaxed">${prompt}</p>
        </div>
      </div>

      <div class="mt-5 pt-3 border-t border-slate-100 flex flex-wrap gap-2">
        ${
          surveyDone
            ? `<span class="flex-1 text-center text-xs font-bold py-2 px-3 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">✓ Attendance &amp; NPS Logged</span>`
            : `<button data-sid="${sid}" class="open-survey-btn flex-1 text-xs font-bold py-2 px-3 rounded-xl transition ${
                isUnlocked
                  ? "bg-brand-charcoal hover:bg-slate-800 text-white"
                  : "bg-slate-200 text-slate-400 cursor-not-allowed"
              }" ${isUnlocked ? "" : "disabled"}>Check In &amp; NPS Survey</button>`
        }
        ${
          hwDone
            ? `<span class="flex-1 text-center text-xs font-bold py-2 px-3 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">✓ Homework Submitted</span>`
            : `<button data-sid="${sid}" class="open-hw-btn flex-1 text-xs font-bold py-2 px-3 rounded-xl border transition ${
                isUnlocked
                  ? "border-slate-300 hover:border-brand-charcoal text-brand-charcoal bg-white"
                  : "border-slate-200 text-slate-400 bg-slate-100 cursor-not-allowed"
              }" ${isUnlocked ? "" : "disabled"}>Submit Homework</button>`
        }
      </div>
    `;

    container.appendChild(card);
  });

  document.querySelectorAll(".open-survey-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const sid = btn.getAttribute("data-sid");
      const session = dashboardCache.sessions.find(s => s.Session_ID === sid);
      if (!session) return;

      document.getElementById("surveySessionId").value = sid;
      document.getElementById("surveyModalDate").textContent = `${session.Day}, ${session.Date} • ${session["Start Time"]} PT`;
      document.getElementById("surveyModalTitle").textContent = session["Event / Session Title"];
      document.getElementById("attendanceConfirmCheck").checked = false;
      document.getElementById("selectedNpsScore").value = "";
      document.getElementById("surveyCommentInput").value = "";
      document.querySelectorAll(".nps-score-btn").forEach(b => {
        b.className = "nps-score-btn py-2 rounded-lg border border-slate-300 text-xs font-bold hover:border-amber-500 transition";
      });
      validateSurveyForm();
      document.getElementById("surveyModal").classList.remove("hidden");
    });
  });

  document.querySelectorAll(".open-hw-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const sid = btn.getAttribute("data-sid");
      const session = dashboardCache.sessions.find(s => s.Session_ID === sid);
      if (!session) return;

      document.getElementById("hwSessionId").value = sid;
      document.getElementById("hwModalTitle").textContent = session["Event / Session Title"];
      document.getElementById("hwModalPrompt").textContent = session.Homework_Prompt;
      document.getElementById("hwSubmissionText").value = "";
      document.getElementById("homeworkModal").classList.remove("hidden");
    });
  });
}
