/**
 * Passport Community - Frontend Controller
 * Founders First CDC (passport.foundersfirstcdc.org)
 */

const API_URL = "https://script.google.com/macros/s/AKfycbxzD4yWphUkEKSerLxNRayU7ceFfE5bYRJrHcVvKBd9Tz5AKYNN2zAJNnbcaPvKrCzsRw/exec";
const STORAGE_KEY = "ffcdc_passport_user_v1";

let currentUser = null;
let dashboardCache = null;
let activeTrackFilter = "ALL";
let previewUnlockAll = false;
let autoRefreshTimer = null;
let knowledgeEntries = [];

document.addEventListener("DOMContentLoaded", async () => {
  setupAuthTabs();
  setupForms();
  setupDashboardTabs();
  setupSessionControlsAndModals();
  setupKnowledgeChatWidget();

  const urlParams = new URLSearchParams(window.location.search);
  const magicToken = urlParams.get("token");

  if (magicToken) {
    try {
      const res = await callApi({ action: "tokenLogin", token: magicToken });
      if (res.ok && res.user) {
        currentUser = res.user;
        localStorage.setItem(STORAGE_KEY, JSON.stringify(currentUser));
        window.history.replaceState({}, document.title, window.location.pathname);
        showToast(`Welcome back, ${currentUser.fullName}!`);
        showDashboard();
        return;
      }
    } catch (e) {}
  }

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
  toast.className = `fixed top-20 left-4 right-4 sm:left-auto sm:right-4 z-50 sm:max-w-sm text-sm px-4 py-3 rounded-xl shadow-lg border transition-all ${
    isError
      ? "bg-red-900 text-white border-red-700"
      : "bg-brand-charcoal dark:bg-slate-800 text-white border-slate-700"
  }`;
  toast.classList.remove("hidden");
  setTimeout(() => toast.classList.add("hidden"), 4500);
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatSessionDate(rawDate) {
  const clean = String(rawDate || "").trim().slice(0, 10);
  const parts = clean.split("-");
  if (parts.length !== 3) return String(rawDate || "");
  const year = Number(parts[0]);
  const month = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  const dt = new Date(Date.UTC(year, month, day, 12, 0, 0));
  return dt.toLocaleDateString("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric"
  });
}

function formatSessionTime(rawTime, fallbackTime) {
  const val = String(rawTime || "").trim();
  if (!val || val.startsWith("1899-12-30")) {
    return fallbackTime;
  }
  if (val.includes("T")) {
    const parsed = new Date(val);
    if (!isNaN(parsed)) {
      return parsed.toLocaleTimeString("en-US", {
        timeZone: "America/Los_Angeles",
        hour: "numeric",
        minute: "2-digit"
      });
    }
  }
  return val;
}

function setupAuthTabs() {
  const tabLoginBtn = document.getElementById("tabLoginBtn");
  const tabRegisterBtn = document.getElementById("tabRegisterBtn");
  const loginForm = document.getElementById("loginForm");
  const registerForm = document.getElementById("registerForm");

  tabLoginBtn.addEventListener("click", () => {
    loginForm.classList.remove("hidden");
    registerForm.classList.add("hidden");
    tabLoginBtn.className = "flex-1 py-2 text-sm font-bold rounded-lg bg-white dark:bg-slate-700 text-brand-charcoal dark:text-white shadow-sm transition";
    tabRegisterBtn.className = "flex-1 py-2 text-sm font-semibold rounded-lg text-slate-600 dark:text-slate-300 hover:text-brand-charcoal dark:hover:text-white transition";
  });

  tabRegisterBtn.addEventListener("click", () => {
    registerForm.classList.remove("hidden");
    loginForm.classList.add("hidden");
    tabRegisterBtn.className = "flex-1 py-2 text-sm font-bold rounded-lg bg-white dark:bg-slate-700 text-brand-charcoal dark:text-white shadow-sm transition";
    tabLoginBtn.className = "flex-1 py-2 text-sm font-semibold rounded-lg text-slate-600 dark:text-slate-300 hover:text-brand-charcoal dark:hover:text-white transition";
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
      btn.textContent = "Create Account for +50 Welcome Points";
    }
  });

  document.getElementById("logoutBtn").addEventListener("click", () => {
    localStorage.removeItem(STORAGE_KEY);
    currentUser = null;
    dashboardCache = null;
    if (autoRefreshTimer) clearInterval(autoRefreshTimer);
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

  document.addEventListener("click", async (e) => {
    const btn = e.target && e.target.closest("#copyMagicLinkBtn");
    if (!btn) return;
    const inp = document.getElementById("personalMagicLinkInput");
    if (!inp || !inp.value) return;

    inp.focus();
    inp.select();
    inp.setSelectionRange(0, 99999);

    let copied = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(inp.value);
        copied = true;
      }
    } catch (err) {}

    if (!copied) {
      try {
        copied = document.execCommand("copy");
      } catch (err) {}
    }

    if (copied) {
      const orig = btn.textContent;
      btn.textContent = "Copied!";
      showToast("Personal magic link copied!");
      setTimeout(() => { btn.textContent = orig; }, 2000);
    } else {
      showToast("Press Ctrl+C (or tap Copy) to copy your link.", true);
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
        b.className = "dash-tab-btn px-3 sm:px-4 py-2.5 sm:py-2 rounded-xl text-xs sm:text-sm font-semibold bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:text-brand-charcoal dark:hover:text-white text-center";
      });
      btn.className = "dash-tab-btn px-3 sm:px-4 py-2.5 sm:py-2 rounded-xl text-xs sm:text-sm font-bold bg-brand-charcoal dark:bg-amber-600 text-white shadow-sm text-center";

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

  if (autoRefreshTimer) clearInterval(autoRefreshTimer);
  autoRefreshTimer = setInterval(() => {
    if (currentUser && !document.hidden) {
      refreshDashboardData(true);
    }
  }, 30000);
}

async function refreshDashboardData(isSilent = false) {
  try {
    const data = await callApi({ action: "getDashboard", email: currentUser.email });
    if (!data.ok) {
      if (!isSilent) showToast(data.error || "Dashboard sync error.", true);
      document.getElementById("sessionsContainer").innerHTML = `<div class="bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-2xl p-6 text-sm text-red-800 dark:text-red-300 col-span-full"><strong>Backend Error:</strong> ${escapeHtml(data.error || "Unknown error")}</div>`;
      return;
    }

    dashboardCache = data;
    if (data.userStats) {
      currentUser.totalPoints = data.userStats.totalPoints;
      currentUser.streakCount = data.userStats.streakCount;
      currentUser.earnedBadges = data.userStats.earnedBadges;
      if (data.userStats.magicToken) currentUser.magicToken = data.userStats.magicToken;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(currentUser));
    }
    updateHeaderAndStats();

    const isAdmin = Boolean(data.isAdmin);
    const trackBadge = document.getElementById("activeTrackBadge");
    const filterBar = document.getElementById("trackFilterBar");
    const previewWrap = document.getElementById("previewModeWrapper");
    if (trackBadge) trackBadge.textContent = `Current and Upcoming: ${data.activeMasterclass || "Masterclass 5"}`;
    if (filterBar) filterBar.classList.toggle("hidden", !isAdmin);
    if (previewWrap) previewWrap.classList.toggle("hidden", !isAdmin);
    if (!isAdmin) {
      previewUnlockAll = false;
      activeTrackFilter = "ALL";
    }

    renderSessions();
    renderLeaderboard();
    renderBadges();
  } catch (err) {
    if (!isSilent) showToast("Could not sync live dashboard data.", true);
  }
}

function updateHeaderAndStats() {
  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };

  setTxt("navUserName", currentUser.fullName || "");
  setTxt("navBusinessName", currentUser.businessName || "");
  setTxt("navStreakBadge", `${currentUser.streakCount || 0} streak`);
  setTxt("dashWelcomeTitle", `Welcome, ${currentUser.fullName || ""}`);
  setTxt("dashBusinessSubtitle", `${currentUser.businessName || ""} • ${currentUser.email || ""}`);

  let displayPoints = Number(currentUser.totalPoints || 0);
  let displayRank = "—";
  if (dashboardCache && Array.isArray(dashboardCache.leaderboard)) {
    const idx = dashboardCache.leaderboard.findIndex(
      m => m.fullName === currentUser.fullName && m.businessName === currentUser.businessName
    );
    if (idx !== -1) {
      displayRank = `#${idx + 1} of ${dashboardCache.leaderboard.length}`;
      displayPoints = Number(dashboardCache.leaderboard[idx].periodPoints ?? displayPoints);
    }
  }

  setTxt("navPointsBadge", `${displayPoints} pts`);
  setTxt("statTotalPoints", displayPoints);
  setTxt("statCurrentRank", displayRank);

  if (dashboardCache && dashboardCache.activeMasterclass) {
    setTxt("heroTrackLabel", dashboardCache.activeMasterclass);
  }

  const zoomBtn = document.getElementById("heroZoomBtn");
  if (dashboardCache && dashboardCache.nextSession) {
    const ns = dashboardCache.nextSession;
    const isClosed = Boolean(dashboardCache.activeTrackLocked && !dashboardCache.isAdmin);
    setTxt("statNextClass", isClosed
      ? `${dashboardCache.activeMasterclass} Concluded • Standings Locked`
      : `${formatSessionDate(ns.Date)} • ${formatSessionTime(ns["Start Time"], "3:30 PM")} PT`
    );
    if (zoomBtn) {
      if (isClosed || !ns.Zoom_Link) {
        zoomBtn.removeAttribute("href");
        zoomBtn.setAttribute("aria-disabled", "true");
        zoomBtn.className = "inline-flex items-center justify-center gap-2 bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 font-bold text-sm px-6 py-3.5 rounded-xl cursor-not-allowed select-none shrink-0";
        zoomBtn.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-slate-400"></span><span>Zoom Closed • Standings Locked</span>`;
      } else {
        zoomBtn.href = ns.Zoom_Link;
        zoomBtn.removeAttribute("aria-disabled");
        zoomBtn.className = "inline-flex items-center justify-center gap-2.5 bg-brand-charcoal dark:bg-amber-600 hover:bg-slate-800 dark:hover:bg-amber-500 text-white font-extrabold text-sm px-6 py-3.5 rounded-xl shadow-sm transition shrink-0";
        zoomBtn.innerHTML = `<span class="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse"></span><span>Join Zoom Session</span>`;
      }
    }
  }

  const magicInput = document.getElementById("personalMagicLinkInput");
  if (magicInput && currentUser.magicToken) {
    magicInput.value = `${window.location.origin}${window.location.pathname}?token=${currentUser.magicToken}`;
  }
}

function setupSessionControlsAndModals() {
  document.querySelectorAll(".track-filter-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      activeTrackFilter = btn.getAttribute("data-track");
      document.querySelectorAll(".track-filter-btn").forEach(b => {
        b.className = "track-filter-btn px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700";
      });
      btn.className = "track-filter-btn px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-600 text-white";
      renderSessions();
    });
  });

  document.addEventListener("change", (e) => {
    if (e.target && e.target.id === "previewUnlockToggle") {
      previewUnlockAll = Boolean(e.target.checked);
      renderSessions();
    }
  });

  const npsGrid = document.getElementById("npsButtonGrid");
  for (let i = 0; i <= 10; i++) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = i;
    btn.className = "nps-score-btn py-2.5 sm:py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-brand-charcoal dark:text-slate-200 hover:border-amber-500 transition";
    btn.addEventListener("click", () => {
      document.getElementById("selectedNpsScore").value = i;
      document.querySelectorAll(".nps-score-btn").forEach(b => {
        b.className = "nps-score-btn py-2.5 sm:py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-brand-charcoal dark:text-slate-200 hover:border-amber-500 transition";
      });
      btn.className = "nps-score-btn py-2.5 sm:py-2 rounded-lg border-2 border-amber-600 bg-amber-600 text-white text-xs font-extrabold shadow-xs";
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
        currentUser.totalPoints = Number(currentUser.totalPoints || 0) + Number(res.pointsEarned || 100);
        updateHeaderAndStats();
        showToast(`Check-in logged! +${res.pointsEarned} pts`);
        await refreshDashboardData(true);
      }
    } catch (err) {
      showToast("Network error submitting survey.", true);
    } finally {
      btn.textContent = "Submit Check In Survey";
      validateSurveyForm();
    }
  });

  const hwFileInput = document.getElementById("hwFileInput");
  const hwFileLabel = document.getElementById("hwFileLabel");
  const clearHwFileBtn = document.getElementById("clearHwFileBtn");

  const resetHwFilePicker = () => {
    if (hwFileInput) hwFileInput.value = "";
    if (hwFileLabel) hwFileLabel.textContent = "Choose PDF, Excel, Slides, Doc, or Image...";
    if (clearHwFileBtn) clearHwFileBtn.classList.add("hidden");
  };

  if (hwFileInput) {
    hwFileInput.addEventListener("change", () => {
      const file = hwFileInput.files && hwFileInput.files[0];
      if (!file) {
        resetHwFilePicker();
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        showToast("File must be 10MB or smaller.", true);
        resetHwFilePicker();
        return;
      }
      hwFileLabel.textContent = `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)`;
      clearHwFileBtn.classList.remove("hidden");
    });

    clearHwFileBtn.addEventListener("click", resetHwFilePicker);
  }

  const closeHw = () => {
    document.getElementById("homeworkModal").classList.add("hidden");
    resetHwFilePicker();
  };
  document.getElementById("closeHwModalBtn").addEventListener("click", closeHw);
  document.getElementById("cancelHwBtn").addEventListener("click", closeHw);

  document.getElementById("homeworkSubmitForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const textVal = document.getElementById("hwSubmissionText").value.trim();
    const file = hwFileInput && hwFileInput.files ? hwFileInput.files[0] : null;

    if (textVal.length < 10 && !file) {
      showToast("Please enter a short note (10+ chars) or attach a file.", true);
      return;
    }

    const btn = document.getElementById("submitHwBtn");
    btn.disabled = true;
    btn.textContent = file ? "Uploading file..." : "Submitting homework...";

    try {
      let fileData = null;
      if (file) {
        fileData = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const base64 = String(reader.result || "").split(",")[1];
            resolve({ name: file.name, mimeType: file.type, base64 });
          };
          reader.onerror = () => reject(new Error("Could not read file."));
          reader.readAsDataURL(file);
        });
      }

      const res = await callApi({
        action: "submitHomework",
        email: currentUser.email,
        sessionId: document.getElementById("hwSessionId").value,
        submissionText: textVal,
        fileData
      });

      if (!res.ok) {
        showToast(res.error || "Could not submit homework.", true);
      } else {
        closeHw();
        currentUser.totalPoints = Number(currentUser.totalPoints || 0) + Number(res.pointsEarned || 100);
        updateHeaderAndStats();
        const bonusNote = res.onTime ? " (includes +50 On-Time Bonus!)" : "";
        showToast(`Homework submitted! +${res.pointsEarned} pts${bonusNote}`);
        await refreshDashboardData(true);
      }
    } catch (err) {
      showToast("Network error uploading homework.", true);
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
  counter.className = commentLen > 33
    ? "text-xs font-bold text-emerald-600 dark:text-emerald-400"
    : "text-xs font-bold text-amber-600 dark:text-amber-400";

  submitBtn.disabled = !(commentLen > 33 && npsSelected && checked);
}

function getCountdownLabel(rawDate) {
  const cleanDate = String(rawDate || "").slice(0, 10);
  const target = new Date(`${cleanDate}T15:30:00-08:00`);
  const now = new Date();
  const diffMs = target - now;

  if (isNaN(diffMs) || diffMs <= 0) return { unlockedByTime: true, label: "Live / Unlocked" };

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

  const toggleEl = document.getElementById("previewUnlockToggle");
  const livePreview = Boolean(previewUnlockAll || (toggleEl && toggleEl.checked));

  container.innerHTML = "";

  filtered.forEach((session, idx) => {
    const sid = session.Session_ID;
    const title = session["Event / Session Title"];
    const formattedDate = formatSessionDate(session.Date);
    const startTime = formatSessionTime(session["Start Time"], "3:30 PM");
    const endTime = formatSessionTime(session["End Time"], "5:00 PM");
    const timeRange = `${startTime} – ${endTime} PT`;
    const host = session.Assignee || "Julie Hoang";
    const prompt = session.Homework_Prompt || "Complete session action item.";

    const surveyDone = completedSurveys.has(sid);
    const hwDone = completedHomework.has(sid);

    const trackLocked = Boolean(session.isTrackLocked && !dashboardCache.isAdmin);
    const timeStatus = getCountdownLabel(session.Date);
    const prevSession = idx > 0 ? filtered[idx - 1] : null;
    const prereqMet = !prevSession || completedSurveys.has(prevSession.Session_ID);
    const isUnlocked = !trackLocked && (livePreview || (timeStatus.unlockedByTime && prereqMet));

    const card = document.createElement("div");
    card.className = `rounded-2xl border p-5 flex flex-col justify-between transition ${
      isUnlocked
        ? "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-xs"
        : "bg-slate-50/80 dark:bg-slate-900/50 border-slate-200/70 dark:border-slate-800/70 opacity-85"
    }`;

    let statusBadgeHtml = "";
    if (surveyDone && hwDone) {
      statusBadgeHtml = `<span class="text-[11px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 px-2.5 py-1 rounded-full shrink-0">Completed</span>`;
    } else if (trackLocked) {
      statusBadgeHtml = `<span class="text-[11px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-2.5 py-1 rounded-full shrink-0">Cohort Closed</span>`;
    } else if (isUnlocked) {
      statusBadgeHtml = `<span class="text-[11px] font-bold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 px-2.5 py-1 rounded-full shrink-0">Open Now</span>`;
    } else if (!timeStatus.unlockedByTime) {
      statusBadgeHtml = `<span class="text-[11px] font-semibold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2.5 py-1 rounded-full shrink-0">${timeStatus.label}</span>`;
    } else {
      statusBadgeHtml = `<span class="text-[11px] font-semibold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 px-2.5 py-1 rounded-full shrink-0">Complete Prior Session</span>`;
    }

    card.innerHTML = `
      <div>
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
          <span class="text-xs font-bold text-slate-500 dark:text-slate-400">${formattedDate} • ${timeRange}</span>
          ${statusBadgeHtml}
        </div>
        <h3 class="text-base font-extrabold text-brand-charcoal dark:text-white leading-snug">${escapeHtml(title)}</h3>
        <p class="text-xs text-slate-500 dark:text-slate-400 mt-1">Facilitator: <strong class="dark:text-slate-200">${escapeHtml(host)}</strong> • Location: ${escapeHtml(session.Location || "Zoom")}</p>
        <details class="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800">
          <summary class="text-[11px] font-bold text-slate-500 dark:text-slate-400 cursor-pointer hover:text-amber-600 select-none">
            View Homework Prompt
          </summary>
          <p class="text-xs text-slate-700 dark:text-slate-300 mt-1.5 leading-relaxed">${escapeHtml(prompt)}</p>
        </details>
      </div>

      <div class="mt-5 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row gap-2">
        ${
          surveyDone
            ? `<span class="flex-1 text-center text-xs font-bold py-2.5 sm:py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">Check-In Logged</span>`
            : `<button data-sid="${sid}" class="open-survey-btn flex-1 text-xs font-bold py-2.5 sm:py-2 px-3 rounded-xl transition ${
                isUnlocked
                  ? "bg-brand-charcoal dark:bg-amber-600 hover:bg-slate-800 dark:hover:bg-amber-500 text-white"
                  : "bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed"
              }" ${isUnlocked ? "" : "disabled"}>Check In Survey</button>`
        }
        ${
          hwDone
            ? `<span class="flex-1 text-center text-xs font-bold py-2.5 sm:py-2 px-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">Homework Submitted</span>`
            : `<button data-sid="${sid}" class="open-hw-btn flex-1 text-xs font-bold py-2.5 sm:py-2 px-3 rounded-xl border transition ${
                isUnlocked
                  ? "border-slate-300 dark:border-slate-700 hover:border-brand-charcoal dark:hover:border-slate-500 text-brand-charcoal dark:text-slate-200 bg-white dark:bg-slate-800"
                  : "border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-600 bg-slate-100 dark:bg-slate-900 cursor-not-allowed"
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

      const startTime = formatSessionTime(session["Start Time"], "3:30 PM");
      document.getElementById("surveySessionId").value = sid;
      document.getElementById("surveyModalDate").textContent = `${formatSessionDate(session.Date)} • ${startTime} PT`;
      document.getElementById("surveyModalTitle").textContent = session["Event / Session Title"];
      document.getElementById("attendanceConfirmCheck").checked = false;
      document.getElementById("selectedNpsScore").value = "";
      document.getElementById("surveyCommentInput").value = "";
      document.querySelectorAll(".nps-score-btn").forEach(b => {
        b.className = "nps-score-btn py-2.5 sm:py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold text-brand-charcoal dark:text-slate-200 hover:border-amber-500 transition";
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

function renderLeaderboard() {
  if (!dashboardCache || !dashboardCache.leaderboard) return;
  const container = document.getElementById("leaderboardContainer");
  const rows = dashboardCache.leaderboard;
  const maxPoints = Math.max(100, ...rows.map(r => Number(r.periodPoints ?? r.totalPoints ?? 0)));

  const updatedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit"
  });

  let chartBarsHtml = rows.map((member, index) => {
    const rank = index + 1;
    const pts = Number(member.periodPoints ?? member.totalPoints ?? 0);
    const pct = Math.max(6, Math.round((pts / maxPoints) * 100));
    const isMe =
      member.fullName === currentUser.fullName &&
      member.businessName === currentUser.businessName;

    let barColor = "bg-brand-charcoal dark:bg-slate-400";
    if (rank === 1) {
      barColor = "bg-amber-500";
    } else if (rank === 2) {
      barColor = "bg-slate-600 dark:bg-slate-500";
    } else if (rank === 3) {
      barColor = "bg-amber-700";
    }

    const isTopQuartile = rows.length >= 4 && rank <= Math.max(1, Math.ceil(rows.length * 0.25));

    return `
      <div class="p-3.5 rounded-xl border ${isMe ? "bg-amber-50/70 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700" : "bg-slate-50/60 dark:bg-slate-800/60 border-slate-200/80 dark:border-slate-700/80"}">
        <div class="flex flex-wrap items-center justify-between gap-2 mb-2">
          <div class="flex items-center gap-2.5">
            <span class="text-xs font-extrabold px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-brand-charcoal dark:text-white">#${rank}</span>
            <div>
              <span class="text-sm font-extrabold text-brand-charcoal dark:text-white">${escapeHtml(member.fullName)}</span>
              ${isMe ? `<span class="ml-1.5 text-[10px] font-bold bg-amber-600 text-white px-2 py-0.5 rounded-full">You</span>` : ""}
              ${isTopQuartile ? `<span class="ml-1 text-[10px] font-semibold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 px-2 py-0.5 rounded-full">Top 25%</span>` : ""}
              <span class="block sm:inline sm:ml-2 text-xs text-slate-500 dark:text-slate-400">${escapeHtml(member.businessName)}</span>
            </div>
          </div>
          <div class="flex items-center gap-3 text-xs font-bold">
            <span class="text-slate-600 dark:text-slate-300">${member.streakCount || 0} streak</span>
            <span class="text-slate-600 dark:text-slate-300">${member.badgeCount || 0} badges</span>
            <span class="text-sm font-extrabold tabular-nums text-brand-charcoal dark:text-white">${pts.toLocaleString()} pts</span>
          </div>
        </div>
        <div class="w-full bg-slate-200/80 dark:bg-slate-700 rounded-full h-3 overflow-hidden">
          <div class="${barColor} h-3 rounded-full transition-all duration-500" style="width: ${pct}%"></div>
        </div>
      </div>
    `;
  }).join("");

  container.innerHTML = `
    <div class="space-y-5">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="text-lg font-extrabold text-brand-charcoal dark:text-white">${dashboardCache.activeTrackLocked ? "Final Locked Standings" : "Live Cohort Standings"} (${escapeHtml(dashboardCache.activeMasterclass || "Current Masterclass")})</h3>
            ${dashboardCache.activeTrackLocked ? `<span class="text-[11px] font-bold bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 px-2.5 py-0.5 rounded-full">Official Final</span>` : ""}
          </div>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Auto-refreshes every 30 seconds • Last synced at ${updatedTime}</p>
        </div>
        <button id="manualRefreshLbBtn" type="button" class="self-start sm:self-auto text-xs font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-brand-charcoal dark:text-white px-3.5 py-2 rounded-xl transition">
          Refresh Standings
        </button>
      </div>

      <div class="space-y-3">
        ${chartBarsHtml || `<p class="text-sm text-slate-500 dark:text-slate-400">No cohort members registered yet.</p>`}
      </div>
    </div>
  `;

  const refreshBtn = document.getElementById("manualRefreshLbBtn");
  if (refreshBtn) {
    refreshBtn.addEventListener("click", async () => {
      refreshBtn.textContent = "Syncing...";
      await refreshDashboardData();
      showToast("Leaderboard synced!");
    });
  }
}

function renderBadges() {
  if (!dashboardCache || !dashboardCache.badges) return;
  const container = document.getElementById("badgesContainer");
  const earnedSet = new Set(currentUser.earnedBadges || []);

  const cardsHtml = dashboardCache.badges.map(badge => {
    const isEarned = earnedSet.has(badge.Badge_ID);
    const iconRaw = String(badge.Icon || "🏅").trim();
    const isImageUrl = iconRaw.startsWith("http://") || iconRaw.startsWith("https://") || iconRaw.startsWith("./");
    const cleanDesc = String(badge.Description || "").replace(/\bNPS\b/g, "check-in");

    const iconVisual = isImageUrl
      ? `<img src="${escapeHtml(iconRaw)}" alt="${escapeHtml(badge.Badge_Name)}" class="w-12 h-12 object-contain mx-auto" />`
      : `<div class="text-4xl leading-none">${escapeHtml(iconRaw)}</div>`;

    return `
      <div class="rounded-2xl border p-5 text-center flex flex-col justify-between transition ${
        isEarned
          ? "bg-white dark:bg-slate-900 border-amber-300 dark:border-amber-700 shadow-xs"
          : "bg-slate-50 dark:bg-slate-900/50 border-slate-200/80 dark:border-slate-800 opacity-60 grayscale"
      }">
        <div>
          <div class="w-16 h-16 rounded-2xl mx-auto flex items-center justify-center mb-3 ${
            isEarned ? "bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800" : "bg-slate-200/60 dark:bg-slate-800"
          }">
            ${iconVisual}
          </div>
          <h4 class="text-sm font-extrabold text-brand-charcoal dark:text-white">${escapeHtml(badge.Badge_Name)}</h4>
          <p class="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">${escapeHtml(cleanDesc)}</p>
        </div>
        <div class="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800">
          ${
            isEarned
              ? `<span class="inline-block text-[11px] font-bold bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 px-3 py-1 rounded-full">Unlocked</span>`
              : `<span class="inline-block text-[11px] font-semibold bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 px-3 py-1 rounded-full">Locked</span>`
          }
        </div>
      </div>
    `;
  }).join("");

  container.innerHTML = `
    <div class="space-y-5">
      <div class="border-b border-slate-200 dark:border-slate-800 pb-4">
        <h3 class="text-lg font-extrabold text-brand-charcoal dark:text-white">Passport Achievement Badges</h3>
        <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Badges unlock automatically as you attend sessions, build streaks, and submit action-plan homework on time.</p>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        ${cardsHtml}
      </div>
    </div>
  `;
}

async function setupKnowledgeChatWidget() {
  const toggleBtn = document.getElementById("toggleKbChatBtn");
  const closeBtn = document.getElementById("closeKbChatBtn");
  const panel = document.getElementById("kbChatPanel");
  const form = document.getElementById("kbChatForm");
  const input = document.getElementById("kbChatInput");

  toggleBtn.addEventListener("click", () => {
    panel.classList.toggle("hidden");
    if (!panel.classList.contains("hidden")) input.focus();
  });

  closeBtn.addEventListener("click", () => {
    panel.classList.add("hidden");
  });

  try {
    const res = await fetch("./knowledge.txt", { cache: "no-store" });
    if (res.ok) {
      const rawText = await res.text();
      knowledgeEntries = parseKnowledgeText(rawText);
    }
  } catch (err) {
    knowledgeEntries = [];
  }

  document.querySelectorAll(".kb-chip").forEach(chip => {
    chip.addEventListener("click", () => {
      const q = chip.getAttribute("data-q");
      handleUserQuestion(q);
    });
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const q = input.value.trim();
    if (!q) return;
    input.value = "";
    handleUserQuestion(q);
  });
}

function parseKnowledgeText(raw) {
  return raw
    .split("===")
    .map(block => block.trim())
    .filter(Boolean)
    .map(block => {
      const qMatch = block.match(/^Q:\s*(.+)$/m);
      const kMatch = block.match(/^KEYWORDS:\s*(.+)$/m);
      const aMatch = block.match(/A:\s*([\s\S]+)$/);
      return {
        question: qMatch ? qMatch[1].trim() : "",
        keywords: kMatch ? kMatch[1].toLowerCase().split(",").map(s => s.trim()).filter(Boolean) : [],
        answer: aMatch ? aMatch[1].trim() : ""
      };
    })
    .filter(entry => entry.answer.length > 0);
}

function findBestKnowledgeAnswer(query) {
  if (!knowledgeEntries.length) {
    return "Our program guide is currently updating. For immediate assistance, please contact your program facilitator.";
  }

  const stopWords = new Set(["how", "what", "when", "where", "why", "who", "do", "does", "is", "are", "the", "a", "an", "to", "for", "in", "on", "of", "my", "i", "can"]);
  const cleanQuery = query.toLowerCase().replace(/[^a-z0-9\s:]/g, " ");
  const tokens = cleanQuery.split(/\s+/).filter(w => w.length > 1 && !stopWords.has(w));

  let bestEntry = null;
  let bestScore = 0;

  knowledgeEntries.forEach(entry => {
    let score = 0;
    const qLower = entry.question.toLowerCase();

    entry.keywords.forEach(kw => {
      if (cleanQuery.includes(kw)) score += 6;
    });

    tokens.forEach(token => {
      if (qLower.includes(token)) score += 3;
      if (entry.keywords.some(kw => kw.includes(token))) score += 2;
    });

    if (score > bestScore) {
      bestScore = score;
      bestEntry = entry;
    }
  });

  if (bestEntry && bestScore >= 2) {
    return bestEntry.answer;
  }

  return "I didn't find an exact match for that in our Passport guide. Try asking about points, session times, the 34-character survey rule, or badges.";
}

function handleUserQuestion(questionText) {
  const feed = document.getElementById("kbChatMessages");

  const userBubble = document.createElement("div");
  userBubble.className = "ml-auto max-w-[85%] bg-brand-charcoal dark:bg-amber-600 text-white rounded-2xl rounded-tr-xs px-3.5 py-2.5 leading-relaxed";
  userBubble.textContent = questionText;
  feed.appendChild(userBubble);

  const answerText = findBestKnowledgeAnswer(questionText);
  const botBubble = document.createElement("div");
  botBubble.className = "mr-auto max-w-[92%] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-2xl rounded-tl-xs px-3.5 py-2.5 leading-relaxed shadow-2xs whitespace-pre-line";
  botBubble.textContent = answerText;
  feed.appendChild(botBubble);

  feed.scrollTop = feed.scrollHeight;
}

