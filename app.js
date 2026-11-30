/**
 * PASSPORT COMMUNITY - FRONTEND CONTROLLER
 * Founders First CDC (passport.foundersfirstcdc.org)
 */

const API_URL = "https://script.google.com/macros/s/AKfycbxzD4yWphUkEKSerLxNRayU7ceFfE5bYRJrHcVvKBd9Tz5AKYNN2zAJNnbcaPvKrCzsRw/exec";
const STORAGE_KEY = "ffcdc_passport_user_v1";

let currentUser = null;
let dashboardCache = null;

document.addEventListener("DOMContentLoaded", () => {
  setupAuthTabs();
  setupForms();
  setupDashboardTabs();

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
    method: "POST", redirect: "follow", redirect: "follow", redirect: "follow",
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
      document.getElementById("sessionsContainer").textContent =
        `Connected! ${data.sessions.length} Masterclass sessions loaded from Google Sheets (UI cards coming in Phase 5).`;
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
