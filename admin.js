// === Pacific Time (America/Los_Angeles) helpers ===
function toPtDatetimeInputValue(isoStr) {
  if (!isoStr) return "";
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/Los_Angeles",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false
    }).formatToParts(d).map((p) => [p.type, p.value])
  );
  const hh = parts.hour === "24" ? "00" : parts.hour;
  return `${parts.year}-${parts.month}-${parts.day}T${hh}:${parts.minute}`;
}

function ptDatetimeInputToIso(val) {
  if (!val) return null;
  const m = String(val).match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return new Date(val).toISOString();
  const [, y, mo, da, hh, mi] = m;
  const guessUtc = Date.UTC(+y, +mo - 1, +da, +hh, +mi, 0);
  const tzName = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    timeZoneName: "shortOffset"
  }).formatToParts(new Date(guessUtc)).find((p) => p.type === "timeZoneName")?.value || "GMT-8";
  const offMatch = tzName.match(/GMT([+-]\d{1,2})/);
  const offsetHours = offMatch ? +offMatch[1] : -8;
  return new Date(guessUtc - offsetHours * 3600 * 1000).toISOString();
}
export function toLocalDatetimeInputValue(isoStr) {
  const d = new Date(isoStr);
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

const KNOWN_TRACKS = ["Masterclass 5", "Masterclass 4", "Masterclass 3", "Masterclass 2", "Masterclass 1"];

function getAllKnownTracks(ctx) {
  const fromSessions = (ctx.dashboardState?.all_sessions || []).map(s => s.track_label).filter(Boolean);
  return Array.from(new Set([...KNOWN_TRACKS, ...fromSessions])).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
}

function shortTrackLabel(track) {
  return String(track || "").replace(/^Masterclass\s*/i, "MC ");
}

function statusBadgeHtml(enr) {
  const short = escapeHtmlLocal(shortTrackLabel(enr.track_label));
  if (enr.status === "dropped") {
    return `<span class="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">${short} • Dropped</span>`;
  }
  if (enr.status === "graduated") {
    return `<span class="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">${short} • Graduated</span>`;
  }
  const hiddenTag = !enr.show_on_leaderboard
    ? ` <span class="text-[9px] uppercase tracking-wide px-1.5 py-0.2 rounded bg-amber-200/80 text-amber-900 dark:bg-amber-900/60 dark:text-amber-200">Hidden</span>`
    : "";
  return `<span class="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">${short} • Active${hiddenTag}</span>`;
}

function escapeHtmlLocal(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function openEditSessionModal(s, ctx) {
  const { supabase, escapeHtml, showToast, loadAuthenticatedDashboard, wireModalDismiss } = ctx;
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
            <label class="block text-xs font-bold mb-1">Start (PT)</label>
            <input id="editSessStart" type="datetime-local" required value="${toPtDatetimeInputValue(s.starts_at)}" class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </div>
          <div>
            <label class="block text-xs font-bold mb-1">End (PT)</label>
            <input id="editSessEnd" type="datetime-local" required value="${toPtDatetimeInputValue(s.ends_at)}" class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold mb-1">Session Agenda and Description</label>
          <textarea id="editSessDesc" rows="2" placeholder="Agenda posts before class." class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">${escapeHtml(s.description || "Agenda posts before class.")}</textarea>
        </div>
        <div>
          <label class="block text-xs font-bold mb-1">Zoom Join URL</label>
          <input id="editSessZoom" type="url" placeholder="https://us02web.zoom.us/j/..." value="${escapeHtml(s.zoom_join_url || "")}" class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
        </div>
        <div>
          <label class="block text-xs font-bold mb-1">Session Recording URL (Vimeo / External Link)</label>
          <input id="editSessRecording" type="url" placeholder="https://player.vimeo.com/video/1249513816 or https://vimeo.com/..." value="${escapeHtml(s.recording_url || "")}" class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label class="block text-xs font-bold mb-1">Slides (PDF Upload or URL)</label>
            <input id="editSessSlidesUrl" type="url" placeholder="https://... or upload PDF below" value="${escapeHtml(s.slides_pdf_url || "")}" class="w-full text-xs px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 mb-1" />
            <input id="editSessSlidesFile" type="file" accept=".pdf" class="w-full text-[11px] file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-800 file:font-bold" />
          </div>
          <div>
            <label class="block text-xs font-bold mb-1">Workbook (PDF Upload or URL)</label>
            <input id="editSessWorkbookUrl" type="url" placeholder="https://... or upload PDF below" value="${escapeHtml(s.workbook_pdf_url || "")}" class="w-full text-xs px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 mb-1" />
            <input id="editSessWorkbookFile" type="file" accept=".pdf" class="w-full text-[11px] file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:bg-slate-100 file:text-slate-800 file:font-bold" />
          </div>
        </div>
        <div>
          <label class="block text-xs font-bold mb-1">Activity Prompt</label>
          <textarea id="editSessSw" rows="2" placeholder="Activity prompt will be posted prior to class." class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">${escapeHtml(s.activity_work_prompt || "")}</textarea>
        </div>
        <div class="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2">
          <div class="text-[11px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300">Test Overrides (Timers Untouched)</div>
          <label class="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            <input id="editSessForceCheckin" type="checkbox" ${s.force_checkin_open ? "checked" : ""} class="rounded border-slate-300 text-amber-600 focus:ring-amber-500" />
            Force Check-in Open
          </label>
          <label class="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            <input id="editSessForceSurvey" type="checkbox" ${s.force_survey_open ? "checked" : ""} class="rounded border-slate-300 text-amber-600 focus:ring-amber-500" />
            Force Survey Open
          </label>
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" id="cancelEditSessionBtn" class="text-xs font-bold px-4 py-2 rounded-xl border border-slate-300">Cancel</button>
          <button type="submit" id="saveEditSessionBtn" class="text-xs font-extrabold px-5 py-2 rounded-xl bg-brand-charcoal text-white hover:bg-slate-800">Save Session</button>
        </div>
      </form>
    </div>
  `;

  document.getElementById("closeEditSessionBtn").onclick = () => modal.classList.add("hidden");
  document.getElementById("cancelEditSessionBtn").onclick = () => modal.classList.add("hidden");

  document.getElementById("adminEditSessionForm").onsubmit = async (e) => {
    e.preventDefault();
    const saveBtn = document.getElementById("saveEditSessionBtn");
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving...";

    try {
      const _fcEl = document.getElementById("editSessForceCheckin");
      const _fsEl = document.getElementById("editSessForceSurvey");
      if (_fcEl && _fsEl) {
        const { error: _ovErr } = await supabase.rpc("set_session_test_overrides", {
          p_session_id: s.id,
          p_force_checkin: _fcEl.checked,
          p_force_survey: _fsEl.checked
        });
        if (_ovErr) throw _ovErr;
      }
      const startsIso = ptDatetimeInputToIso(document.getElementById("editSessStart").value);
      const endsIso = ptDatetimeInputToIso(document.getElementById("editSessEnd").value);
      let slidesUrl = document.getElementById("editSessSlidesUrl").value.trim();
      let workbookUrl = document.getElementById("editSessWorkbookUrl").value.trim();

      const slidesFile = document.getElementById("editSessSlidesFile")?.files?.[0];
      if (slidesFile) {
        const path = `${s.id}/slides-${Date.now()}.pdf`;
        const { error: upErr } = await supabase.storage.from("session-materials").upload(path, slidesFile, { upsert: true, contentType: "application/pdf" });
        if (upErr) throw upErr;
        slidesUrl = supabase.storage.from("session-materials").getPublicUrl(path).data.publicUrl;
      }

      const workbookFile = document.getElementById("editSessWorkbookFile")?.files?.[0];
      if (workbookFile) {
        const path = `${s.id}/workbook-${Date.now()}.pdf`;
        const { error: upErr } = await supabase.storage.from("session-materials").upload(path, workbookFile, { upsert: true, contentType: "application/pdf" });
        if (upErr) throw upErr;
        workbookUrl = supabase.storage.from("session-materials").getPublicUrl(path).data.publicUrl;
      }

      const { error } = await supabase.rpc("admin_update_session", {
        p_session_id: s.id,
        p_title: document.getElementById("editSessTitle").value.trim(),
        p_starts_at: startsIso,
        p_ends_at: endsIso,
        p_zoom_join_url: document.getElementById("editSessZoom").value.trim(),
        p_activity_work_prompt: document.getElementById("editSessSw").value.trim(),
        p_description: document.getElementById("editSessDesc").value.trim(),
        p_slides_pdf_url: slidesUrl,
        p_workbook_pdf_url: workbookUrl,
        p_recording_url: document.getElementById("editSessRecording")?.value.trim() || ""
      });
      if (error) throw error;

      modal.classList.add("hidden");
      showToast(`Saved changes to ${s.id}!`);
      await loadAuthenticatedDashboard();
    } catch (err) {
      showToast(err.message || "Could not save session.", true);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = "Save Session";
    }
  };


}

export async function loadAdminRoster(ctx) {
  const { supabase, dashboardState, escapeHtml, showToast, wireModalDismiss } = ctx;
  const list = document.getElementById("adminRosterList");
  if (!list) return;

  const [profilesRes, enrollmentsRes] = await Promise.all([
    supabase.rpc("admin_list_profiles"),
    supabase.rpc("admin_list_member_enrollments")
  ]);

  if (profilesRes.error || !profilesRes.data) {
    list.textContent = profilesRes.error?.message || "Unable to load users.";
    return;
  }

  const users = profilesRes.data;
  const allEnrollments = enrollmentsRes.data || [];
  const enrollmentsByUser = new Map();
  for (const row of allEnrollments) {
    if (!enrollmentsByUser.has(row.user_id)) enrollmentsByUser.set(row.user_id, []);
    enrollmentsByUser.get(row.user_id).push(row);
  }

  const allTracks = getAllKnownTracks(ctx);
  let searchQuery = "";
  let trackFilter = "ALL";
  let statusFilter = "ALL";
  let visibleCount = 25;

  const renderDirectory = () => {
    const filtered = users.filter(u => {
      const userEnrs = enrollmentsByUser.get(u.id) || [];
      if (searchQuery) {
        const hay = `${u.public_alias || ""} ${u.email || ""}`.toLowerCase();
        if (!hay.includes(searchQuery)) return false;
      }
      if (trackFilter !== "ALL") {
        if (!userEnrs.some(e => e.track_label === trackFilter)) return false;
      }
      if (statusFilter !== "ALL") {
        if (statusFilter === "hidden") {
          if (!userEnrs.some(e => !e.show_on_leaderboard)) return false;
        } else if (!userEnrs.some(e => e.status === statusFilter && (trackFilter === "ALL" || e.track_label === trackFilter))) {
          return false;
        }
      }
      return true;
    });

    const slice = filtered.slice(0, visibleCount);

    list.innerHTML = `
      <div class="space-y-3">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div class="text-xs font-extrabold uppercase tracking-wide text-slate-600 dark:text-slate-400">
            Members (${filtered.length}${filtered.length !== users.length ? ` of ${users.length}` : ""})
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <input id="rosterSearchInput" type="search" value="${escapeHtml(searchQuery)}" placeholder="Search company or email..." class="text-xs px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 min-w-[200px]" />
            <select id="rosterTrackFilter" class="text-xs font-bold px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
              <option value="ALL" ${trackFilter === "ALL" ? "selected" : ""}>All Cohorts</option>
              ${allTracks.map(t => `<option value="${escapeHtml(t)}" ${trackFilter === t ? "selected" : ""}>${escapeHtml(t)}</option>`).join("")}
            </select>
            <select id="rosterStatusFilter" class="text-xs font-bold px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
              <option value="ALL" ${statusFilter === "ALL" ? "selected" : ""}>All Statuses</option>
              <option value="active" ${statusFilter === "active" ? "selected" : ""}>Active</option>
              <option value="graduated" ${statusFilter === "graduated" ? "selected" : ""}>Graduated</option>
              <option value="dropped" ${statusFilter === "dropped" ? "selected" : ""}>Dropped</option>
              <option value="hidden" ${statusFilter === "hidden" ? "selected" : ""}>Hidden on Board</option>
            </select>
          </div>
        </div>

        <div class="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-950/40">
          ${slice.length === 0
            ? `<div class="p-4 text-xs text-slate-500">No members match your current filter.</div>`
            : slice.map(u => {
                const isCurrentUser = u.public_alias === dashboardState?.alias;
                const userEnrs = (enrollmentsByUser.get(u.id) || []).sort((a, b) => b.track_label.localeCompare(a.track_label, undefined, { numeric: true }));
                return `
                  <div class="px-3.5 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 hover:bg-slate-50/80 dark:hover:bg-slate-900/60 transition">
                    <div class="min-w-0 flex-1 space-y-1">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="text-xs font-extrabold text-brand-charcoal dark:text-white">${escapeHtml(u.public_alias)}</span>
                        <span class="text-[11px] text-slate-500 truncate">${escapeHtml(u.email)}</span>
                        ${u.role === "admin" ? `<span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-amber-600 text-white">Admin</span>` : ""}
                        <span class="text-[11px] font-bold tabular-nums text-amber-700 dark:text-amber-400">• ${Number(u.score)} pts</span>
                      </div>
                      <div class="flex flex-wrap items-center gap-1.5">
                        ${userEnrs.length
                          ? userEnrs.map(e => statusBadgeHtml(e)).join("")
                          : `<span class="text-[10px] font-semibold text-slate-400 italic">No active cohorts</span>`
                        }
                        <span class="text-[10px] text-slate-400 ml-1">• SMS: ${u.sms_opt_in ? "On" : "Off"}</span>
                      </div>
                    </div>

                    <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button type="button" data-uid="${escapeHtml(u.id)}" data-alias="${escapeHtml(u.public_alias)}" data-email="${escapeHtml(u.email)}" class="manage-cohorts-btn text-[11px] font-extrabold px-2.5 py-1.5 rounded-lg bg-brand-charcoal dark:bg-amber-600 text-white hover:opacity-90">Enroll</button>
                      <button type="button" data-uid="${escapeHtml(u.id)}" data-alias="${escapeHtml(u.public_alias)}" class="award-bonus-btn text-[11px] font-bold px-2.5 py-1.5 rounded-lg border border-emerald-300 text-emerald-800 dark:text-emerald-300 bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100">+ Bonus</button>
                      <button type="button" data-uid="${escapeHtml(u.id)}" data-alias="${escapeHtml(u.public_alias)}" data-email="${escapeHtml(u.email)}" data-sms="${u.sms_opt_in ? "1" : "0"}" class="send-dm-btn text-[11px] font-bold px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-brand-charcoal">Message</button>
                      ${isCurrentUser
                        ? ""
                        : `<button type="button" data-uid="${escapeHtml(u.id || u.user_id || "")}" data-email="${escapeHtml(u.email || "")}" data-company="${escapeHtml(u.company_name || u.alias || "")}" data-phone="${escapeHtml(u.phone || "")}" data-linkedin="${escapeHtml(u.linkedin_url || "")}" data-sms="${u.sms_opt_in ? "true" : "false"}" class="edit-profile-btn text-[11px] font-semibold px-2 py-1.5 rounded-lg text-slate-500 hover:text-brand-charcoal dark:hover:text-white">Profile</button><button type="button" data-email="${escapeHtml(u.email)}" data-next-role="${u.role === "admin" ? "member" : "admin"}" class="toggle-role-btn text-[11px] font-semibold px-2 py-1.5 rounded-lg text-slate-500 hover:text-brand-charcoal dark:hover:text-white">${u.role === "admin" ? "Revoke Admin" : "Make Admin"}</button>`
                      }
                    </div>
                  </div>
                `;
              }).join("")
          }
        </div>

        ${visibleCount < filtered.length ? `<div><button type="button" id="loadMoreRosterBtn" class="text-xs font-bold px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white dark:bg-slate-800 hover:border-brand-charcoal">Show More (${filtered.length - visibleCount} remaining)</button></div>` : ""}
      </div>
    `;

    document.getElementById("rosterSearchInput")?.addEventListener("input", (e) => {
      searchQuery = e.target.value.trim().toLowerCase();
      visibleCount = 25;
      renderDirectory();
      const inp = document.getElementById("rosterSearchInput");
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });

    document.getElementById("rosterTrackFilter")?.addEventListener("change", (e) => {
      trackFilter = e.target.value;
      visibleCount = 25;
      renderDirectory();
    });

    document.getElementById("rosterStatusFilter")?.addEventListener("change", (e) => {
      statusFilter = e.target.value;
      visibleCount = 25;
      renderDirectory();
    });

    document.getElementById("loadMoreRosterBtn")?.addEventListener("click", () => {
      visibleCount += 25;
      renderDirectory();
    });

    list.querySelectorAll(".manage-cohorts-btn").forEach(btn => {
      btn.onclick = () => openManageCohortsModal(
        btn.getAttribute("data-uid"),
        btn.getAttribute("data-alias"),
        btn.getAttribute("data-email"),
        enrollmentsByUser.get(btn.getAttribute("data-uid")) || [],
        allTracks,
        ctx
      );
    });

    list.querySelectorAll(".award-bonus-btn").forEach(btn => {
      btn.onclick = () => openBonusPointsModal(btn.getAttribute("data-uid"), btn.getAttribute("data-alias"), ctx);
    });

    list.querySelectorAll(".send-dm-btn").forEach(btn => {
      btn.onclick = () => openDirectMessageModal(
        btn.getAttribute("data-uid"),
        btn.getAttribute("data-alias"),
        btn.getAttribute("data-email"),
        btn.getAttribute("data-sms") === "1",
        ctx
      );
    });

    list.querySelectorAll(".edit-profile-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const uid      = btn.getAttribute("data-uid") || "";
      const email    = btn.getAttribute("data-email") || "";
      const company  = btn.getAttribute("data-company") || "";
      const phone    = btn.getAttribute("data-phone") || "";
      const linkedin = btn.getAttribute("data-linkedin") || "";
      const smsOn    = btn.getAttribute("data-sms") === "true";

      document.getElementById("adminMemberProfileModal")?.remove();
      const modal = document.createElement("div");
      modal.id = "adminMemberProfileModal";
      modal.className = "fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4";
      modal.setAttribute("role", "dialog");
      modal.setAttribute("aria-modal", "true");
      modal.innerHTML = `
        <div class="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 shadow-xl relative">
          <button type="button" id="closeAdminProfileModal" aria-label="Close" class="absolute top-3 right-3 w-8 h-8 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center font-bold">&times;</button>
          <h3 class="text-base font-extrabold text-slate-900 dark:text-white">Edit Member Profile</h3>
          <p class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 mb-4">${escapeHtml(email)}</p>
          <form id="adminMemberProfileForm" class="space-y-3">
            <div>
              <label class="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">Company Name</label>
              <input id="ampCompany" type="text" value="${escapeHtml(company)}" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">Phone</label>
              <input id="ampPhone" type="tel" value="${escapeHtml(phone)}" placeholder="(817) 555-1234" class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
            </div>
            <div>
              <label class="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">LinkedIn URL</label>
              <input id="ampLinkedin" type="url" value="${escapeHtml(linkedin)}" placeholder="https://www.linkedin.com/in/..." class="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs" />
            </div>
            <label class="flex items-center gap-2 pt-1 cursor-pointer">
              <input id="ampSmsOptIn" type="checkbox" ${smsOn ? "checked" : ""} class="rounded border-slate-300" />
              <span class="text-xs font-semibold text-slate-700 dark:text-slate-300">SMS notifications enabled</span>
            </label>
            <p id="ampError" class="hidden text-xs font-semibold text-red-600 dark:text-red-400"></p>
            <div class="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2">
          <div class="text-[11px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300">Test Overrides (Timers Untouched)</div>
          <label class="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            Force Check-in Open
          </label>
          <label class="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            Force Survey Open
          </label>
        </div>
        <div class="flex justify-end gap-2 pt-2">
              <button type="button" id="cancelAdminProfileModal" class="px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold">Cancel</button>
              <button type="submit" id="saveAdminProfileBtn" class="px-4 py-2 rounded-xl bg-brand-charcoal dark:bg-amber-600 text-white text-xs font-extrabold">Save Changes</button>
            </div>
          </form>
        </div>
      `;
      document.body.appendChild(modal);

      const close = () => { modal.remove(); document.removeEventListener("keydown", onKey); };
      const onKey = (ev) => { if (ev.key === "Escape") close(); };
      document.addEventListener("keydown", onKey);
      modal.querySelector("#closeAdminProfileModal")?.addEventListener("click", close);
      modal.querySelector("#cancelAdminProfileModal")?.addEventListener("click", close);
      modal.addEventListener("click", (ev) => { if (ev.target === modal) close(); });

      modal.querySelector("#adminMemberProfileForm")?.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const errEl = modal.querySelector("#ampError");
        const saveBtn = modal.querySelector("#saveAdminProfileBtn");
        errEl.classList.add("hidden");
        saveBtn.disabled = true;
        saveBtn.textContent = "Saving...";

        const nextCompany  = modal.querySelector("#ampCompany").value.trim();
        const nextPhone    = modal.querySelector("#ampPhone").value.trim();
        const nextLinkedin = modal.querySelector("#ampLinkedin").value.trim();
        const nextSms      = modal.querySelector("#ampSmsOptIn").checked;

        const { error } = await supabase.rpc("admin_update_member_profile", {
          p_user_id: uid,
          p_company_name: nextCompany,
          p_phone: nextPhone,
          p_linkedin_url: nextLinkedin,
          p_sms_opt_in: nextSms
        });

        if (error) {
          errEl.textContent = error.message;
          errEl.classList.remove("hidden");
          saveBtn.disabled = false;
          saveBtn.textContent = "Save Changes";
          return;
        }

        btn.setAttribute("data-company", nextCompany);
        btn.setAttribute("data-phone", nextPhone);
        btn.setAttribute("data-linkedin", nextLinkedin);
        btn.setAttribute("data-sms", nextSms ? "true" : "false");
        if (typeof showToast === "function") showToast(`Updated profile for ${nextCompany || email}.`);
        close();
      });
    });
  });
  list.querySelectorAll(".toggle-role-btn").forEach(btn => {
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
          await loadAdminRoster(ctx);
        }
      };
    });
  };

  renderDirectory();
}

export function openManageCohortsModal(userId, alias, email, currentEnrollments, allTracks, ctx) {
  const { supabase, escapeHtml, showToast, loadAuthenticatedDashboard, wireModalDismiss } = ctx;
  let modal = document.getElementById("adminManageCohortsModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "adminManageCohortsModal";
    modal.className = "fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center overflow-y-auto p-4";
    document.body.appendChild(modal);
  }

  const byTrack = new Map(currentEnrollments.map(e => [e.track_label, e]));
  modal.classList.remove("hidden");
  wireModalDismiss(modal);

  modal.innerHTML = `
    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-xl w-full max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 shadow-2xl space-y-4">
      <div class="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div class="min-w-0">
          <h3 class="text-base font-extrabold">Manage Cohorts and Leaderboard Visibility</h3>
          <p class="text-xs text-slate-500 truncate">${escapeHtml(alias)} (${escapeHtml(email)})</p>
        </div>
        <button type="button" id="closeCohortsModalBtn" class="shrink-0 text-xs font-bold px-2.5 py-1 rounded-lg border border-slate-300">Close</button>
      </div>

      <p class="text-[11px] text-slate-600 dark:text-slate-400">
        Control which past and upcoming Masterclasses this member can access, set their cohort status (<strong>Active</strong>, <strong>Graduated</strong>, or <strong>Dropped</strong>), or hide them from a specific leaderboard. Dropped members are automatically removed from that cohort's leaderboard.
      </p>

      <div class="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        ${allTracks.map((track, idx) => {
          const existing = byTrack.get(track);
          const isEnrolled = Boolean(existing);
          const status = existing?.status || "active";
          const showLb = existing ? Boolean(existing.show_on_leaderboard) && status !== "dropped" : true;
          return `
            <div class="p-3.5 bg-white dark:bg-slate-950/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3" data-track-row="${idx}">
              <label class="flex items-center gap-2.5 cursor-pointer min-w-[160px]">
                <input type="checkbox" class="cohort-enrolled-chk rounded text-amber-600" data-track="${escapeHtml(track)}" ${isEnrolled ? "checked" : ""} />
                <span class="text-xs font-extrabold">${escapeHtml(track)}</span>
              </label>

              <div class="flex flex-wrap items-center gap-2.5 ${isEnrolled ? "" : "opacity-40 pointer-events-none"}" data-controls-for="${idx}">
                <select class="cohort-status-sel text-xs font-bold px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
                  <option value="active" ${status === "active" ? "selected" : ""}>Active</option>
                  <option value="graduated" ${status === "graduated" ? "selected" : ""}>Graduated</option>
                  <option value="dropped" ${status === "dropped" ? "selected" : ""}>Dropped</option>
                </select>

                <label class="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer select-none">
                  <input type="checkbox" class="cohort-visible-chk rounded text-emerald-600" ${showLb ? "checked" : ""} ${status === "dropped" ? "disabled" : ""} />
                  <span>Show on Leaderboard</span>
                </label>
              </div>
            </div>
          `;
        }).join("")}
      </div>

      <div class="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2">
          <div class="text-[11px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300">Test Overrides (Timers Untouched)</div>
          <label class="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            Force Check-in Open
          </label>
          <label class="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            Force Survey Open
          </label>
        </div>
        <div class="flex justify-end gap-2 pt-2">
        <button type="button" id="cancelCohortsModalBtn" class="text-xs font-bold px-4 py-2 rounded-xl border border-slate-300">Cancel</button>
        <button type="button" id="saveCohortsModalBtn" class="text-xs font-extrabold px-5 py-2 rounded-xl bg-brand-charcoal dark:bg-amber-600 text-white hover:opacity-95">Save Cohort Settings</button>
      </div>

      <div class="pt-4 mt-2 border-t border-amber-200 dark:border-amber-900/60 space-y-2.5">
        <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h4 class="text-[11px] font-extrabold uppercase tracking-wide text-amber-800 dark:text-amber-300">Reset Cohort Progress</h4>
            <p class="text-[11px] text-slate-600 dark:text-slate-400">Removes check-ins, surveys, and activity uploads for this user in the selected cohort.</p>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <select id="clearActivityTrackSelect" aria-label="Cohort to reset" class="text-[11px] font-bold px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-800">
              <option value="Masterclass 15">Masterclass 15</option>
              <option value="Masterclass 14">Masterclass 14</option>
              <option value="Masterclass 13">Masterclass 13</option>
              <option value="Masterclass 12">Masterclass 12</option>
              <option value="Masterclass 11">Masterclass 11</option>
              <option value="Masterclass 10">Masterclass 10</option>
              <option value="Masterclass 9">Masterclass 9</option>
              <option value="Masterclass 8">Masterclass 8</option>
              <option value="Masterclass 7">Masterclass 7</option>
              <option value="Masterclass 6">Masterclass 6</option>
              <option value="Masterclass 5" selected>Masterclass 5</option>
              <option value="Masterclass 4">Masterclass 4</option>
              <option value="Masterclass 3">Masterclass 3</option>
              <option value="Masterclass 2">Masterclass 2</option>
              <option value="Masterclass 1">Masterclass 1</option>
            </select>
            <button type="button" id="clearUserActivityBtn" class="whitespace-nowrap text-[11px] font-extrabold px-3 py-1.5 rounded-lg border border-amber-400 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/60 transition">
              Reset Progress
            </button>
          </div>
        </div>
      </div>

      <div class="pt-4 mt-2 border-t border-rose-200 dark:border-rose-900/60 space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div>
            <h4 class="text-[11px] font-extrabold uppercase tracking-wide text-rose-700 dark:text-rose-400">Delete Test Account</h4>
            <p class="text-[11px] text-slate-600 dark:text-slate-400">Permanently removes this non-admin account and all associated logs.</p>
          </div>
          <button type="button" id="revealDeleteUserBtn" class="shrink-0 text-[11px] font-extrabold px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40">
            Delete User...
          </button>
        </div>

        <div id="confirmDeleteUserBox" class="hidden p-3 rounded-xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 space-y-2">
          <p class="text-[11px] font-semibold text-rose-900 dark:text-rose-200">
            Type <strong>DELETE</strong> below to permanently delete <strong>${escapeHtml(alias)}</strong> (${escapeHtml(email)}):
          </p>
          <div class="flex flex-col sm:flex-row gap-2">
            <input id="confirmDeleteUserInput" type="text" autocomplete="off" placeholder="Type DELETE"
              class="flex-1 text-xs font-mono px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900" />
            <button type="button" id="executeDeleteUserBtn" disabled
              class="text-xs font-extrabold px-4 py-1.5 rounded-lg bg-rose-600 text-white disabled:opacity-40 hover:bg-rose-700 transition">
              Permanently Delete
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById("closeCohortsModalBtn").onclick = () => modal.classList.add("hidden");
  document.getElementById("clearUserActivityBtn")?.addEventListener("click", async () => {
    const track = document.getElementById("clearActivityTrackSelect")?.value || "Masterclass 5";
    const ok = window.confirm(`Reset ALL check-ins, surveys, and activity uploads for ${alias} in ${track}?`);
    if (!ok) return;
    const btn = document.getElementById("clearUserActivityBtn");
    btn.disabled = true;
    btn.textContent = "Clearing...";
    try {
      const { data, error } = await supabase.rpc("admin_clear_user_session_activity", {
        p_target_user_id: userId,
        p_track_label: track,
        p_session_number: null
      });
      if (error) throw error;
      const c = data?.checkins_deleted ?? 0;
      const s = data?.surveys_deleted ?? 0;
      const a = data?.activities_deleted ?? 0;
      showToast(`Cleared ${c} check-in(s), ${s} survey(s), and ${a} activity upload(s) for ${alias} in ${track}.`);
    } catch (err) {
      showToast(err.message || "Could not clear test activity.", true);
    } finally {
      btn.disabled = false;
      btn.textContent = "Reset Progress";
    }
  });
  document.getElementById("cancelCohortsModalBtn").onclick = () => modal.classList.add("hidden");

  modal.querySelectorAll("[data-track-row]").forEach(row => {
    const idx = row.getAttribute("data-track-row");
    const enrolledChk = row.querySelector(".cohort-enrolled-chk");
    const controls = row.querySelector(`[data-controls-for="${idx}"]`);
    const statusSel = row.querySelector(".cohort-status-sel");
    const visibleChk = row.querySelector(".cohort-visible-chk");

    enrolledChk.addEventListener("change", () => {
      controls.classList.toggle("opacity-40", !enrolledChk.checked);
      controls.classList.toggle("pointer-events-none", !enrolledChk.checked);
    });

    statusSel.addEventListener("change", () => {
      if (statusSel.value === "dropped") {
        visibleChk.checked = false;
        visibleChk.disabled = true;
      } else {
        visibleChk.disabled = false;
        visibleChk.checked = true;
      }
    });
  });

  document.getElementById("saveCohortsModalBtn").onclick = async () => {
    const saveBtn = document.getElementById("saveCohortsModalBtn");
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving...";

    try {
      const rows = Array.from(modal.querySelectorAll("[data-track-row]"));
      for (const row of rows) {
        const enrolledChk = row.querySelector(".cohort-enrolled-chk");
        const statusSel = row.querySelector(".cohort-status-sel");
        const visibleChk = row.querySelector(".cohort-visible-chk");
        const track = enrolledChk.getAttribute("data-track");
        const enrolled = enrolledChk.checked;
        const status = statusSel.value;
        const showOnLb = status === "dropped" ? false : visibleChk.checked;

        const { error } = await supabase.rpc("admin_set_member_enrollment", {
          p_target_user_id: userId,
          p_track_label: track,
          p_enrolled: enrolled,
          p_status: status,
          p_show_on_leaderboard: showOnLb
        });
        if (error) throw error;
      }

      modal.classList.add("hidden");
      showToast(`Updated cohort access and leaderboard visibility for ${alias}!`);
      Object.keys(sessionStorage).filter(k => k.startsWith("passport_public_lb")).forEach(k => sessionStorage.removeItem(k));
      await loadAdminRoster(ctx);
    } catch (err) {
      showToast(err.message || "Could not update cohort enrollments.", true);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = "Save Cohort Settings";
    }
  };

  const revealDelBtn = document.getElementById("revealDeleteUserBtn");
  const confirmDelBox = document.getElementById("confirmDeleteUserBox");
  const confirmDelInput = document.getElementById("confirmDeleteUserInput");
  const execDelBtn = document.getElementById("executeDeleteUserBtn");

  revealDelBtn?.addEventListener("click", () => {
    confirmDelBox?.classList.toggle("hidden");
    if (!confirmDelBox?.classList.contains("hidden")) {
      confirmDelInput?.focus();
    }
  });

  confirmDelInput?.addEventListener("input", () => {
    if (execDelBtn) {
      execDelBtn.disabled = confirmDelInput.value.trim() !== "DELETE";
    }
  });

  execDelBtn?.addEventListener("click", async () => {
    if (confirmDelInput?.value.trim() !== "DELETE") return;
    execDelBtn.disabled = true;
    execDelBtn.textContent = "Deleting...";

    try {
      const { error } = await supabase.rpc("admin_delete_user", {
        p_target_user_id: userId
      });
      if (error) throw error;

      Object.keys(sessionStorage)
        .filter(k => k.startsWith("passport_public_lb"))
        .forEach(k => sessionStorage.removeItem(k));

      modal.classList.add("hidden");
      showToast(`Deleted account ${alias} (${email}).`);
      await loadAdminRoster(ctx);
    } catch (err) {
      showToast(err.message || "Could not delete user account.", true);
      execDelBtn.disabled = false;
      execDelBtn.textContent = "Permanently Delete";
    }
  });
}

export function openBonusPointsModal(userId, alias, ctx) {
  const { supabase, dashboardState, escapeHtml, showToast, loadAuthenticatedDashboard, wireModalDismiss, adminShowAll } = ctx;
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
        <div class="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2">
          <div class="text-[11px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300">Test Overrides (Timers Untouched)</div>
          <label class="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            Force Check-in Open
          </label>
          <label class="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            Force Survey Open
          </label>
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
      Object.keys(sessionStorage).filter(k => k.startsWith("passport_public_lb")).forEach(k => sessionStorage.removeItem(k));
      if (adminShowAll) await loadAdminRoster(ctx);
    }
  };
}

export function openDirectMessageModal(userId, alias, email, hasSms, ctx) {
  const { supabase, SUPABASE_URL, SUPABASE_ANON_KEY, escapeHtml, showToast, loadAuthenticatedDashboard, wireModalDismiss } = ctx;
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
        <div class="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2">
          <div class="text-[11px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300">Test Overrides (Timers Untouched)</div>
          <label class="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            Force Check-in Open
          </label>
          <label class="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            Force Survey Open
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

export async function openAdminActivityWorkModal(ctx) {
  const { supabase, escapeHtml, wireModalDismiss } = ctx;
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
    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-4xl w-full max-h-[88vh] flex flex-col shadow-2xl overflow-hidden">
      <div class="flex items-start justify-between gap-3 px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h3 class="text-base sm:text-lg font-extrabold text-brand-charcoal dark:text-white">Activity</h3>
            <span id="swReviewTotalBadge" class="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">Loading...</span>
          </div>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Organized by Masterclass and Session (newest submissions first).</p>
        </div>
        <button type="button" id="closeAdminSwModalBtn" class="shrink-0 text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 transition">Close</button>
      </div>

      <div id="swReviewControls" class="hidden px-6 py-3 bg-slate-50/80 dark:bg-slate-950/40 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
        <input id="swReviewSearch" type="search" placeholder="Search company or notes..." class="flex-1 min-w-[180px] text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500" />
        <select id="swReviewTrackFilter" class="text-xs font-bold px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"></select>
        <select id="swReviewSessionFilter" class="text-xs font-bold px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"></select>
      </div>

      <div id="adminSwListBody" class="p-6 overflow-y-auto space-y-4 text-xs flex-1 min-h-0">Loading submissions...</div>
    </div>
  `;

  document.getElementById("closeAdminSwModalBtn")?.addEventListener("click", () => modal.classList.add("hidden"));

  const body = document.getElementById("adminSwListBody");
  const totalBadge = document.getElementById("swReviewTotalBadge");
  const controlsBar = document.getElementById("swReviewControls");
  const searchInp = document.getElementById("swReviewSearch");
  const trackSel = document.getElementById("swReviewTrackFilter");
  const sessionSel = document.getElementById("swReviewSessionFilter");

  const { data, error } = await supabase.rpc("admin_list_activity_work_submissions");
  if (error) {
    if (totalBadge) totalBadge.textContent = "Error";
    body.innerHTML = `<p class="text-red-600 font-semibold">${escapeHtml(error.message)}</p>`;
    return;
  }
  if (!data || !data.length) {
    if (totalBadge) totalBadge.textContent = "0 Total";
    body.innerHTML = `<div class="p-8 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-slate-500">No Activity submissions yet.</div>`;
    return;
  }

  const cleanFileName = (path) => {
    const raw = String(path || "").split("/").pop() || "Attachment";
    const stripped = raw.replace(/^[A-Za-z0-9-]+-\d{10,}-/, "");
    return stripped.replace(/_/g, " ");
  };

  const cleanSessionTitle = (title) => String(title || "").replace(/^Passport Community\s+/i, "").trim();

  const extractTrack = (item) => {
    const m = String(item.session_title || "").match(/(Masterclass\s*\d+)/i);
    return m ? m[1].replace(/\s+/g, " ") : "Other Sessions";
  };

  const enriched = await Promise.all(data.map(async (item) => {
    let signedUrl = "";
    if (item.storage_path) {
      const { data: signed } = await supabase.storage.from("cohort-activity-work").createSignedUrl(item.storage_path, 3600);
      if (signed?.signedUrl) signedUrl = signed.signedUrl;
    }
    const ts = item.created_at || item.submitted_at || "";
    return {
      ...item,
      _track: extractTrack(item),
      _sessionTitle: cleanSessionTitle(item.session_title),
      _notes: String(item.notes_text || item.notes || "").trim(),
      _fileName: item.storage_path ? cleanFileName(item.storage_path) : "",
      _signedUrl: signedUrl,
      _ts: ts ? new Date(ts).getTime() : 0,
      _dateLabel: ts
        ? new Date(ts).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })
        : ""
    };
  }));

  enriched.sort((a, b) => b._ts - a._ts);

  const tracks = Array.from(new Set(enriched.map((x) => x._track))).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  trackSel.innerHTML = `<option value="ALL">All Masterclasses</option>` + tracks.map((t) => `<option value="${escapeHtml(t)}">${escapeHtml(t)}</option>`).join("");

  const populateSessions = (selectedTrack) => {
    const pool = selectedTrack === "ALL" ? enriched : enriched.filter((x) => x._track === selectedTrack);
    const sessions = Array.from(new Set(pool.map((x) => x._sessionTitle))).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    sessionSel.innerHTML = `<option value="ALL">All Sessions</option>` + sessions.map((s) => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
  };
  populateSessions("ALL");
  controlsBar?.classList.remove("hidden");

  const renderGrouped = () => {
    const q = (searchInp?.value || "").trim().toLowerCase();
    const selTrack = trackSel?.value || "ALL";
    const selSess = sessionSel?.value || "ALL";

    const filtered = enriched.filter((item) => {
      if (selTrack !== "ALL" && item._track !== selTrack) return false;
      if (selSess !== "ALL" && item._sessionTitle !== selSess) return false;
      if (q) {
        const hay = `${item.public_alias || ""} ${item._notes} ${item._fileName} ${item._sessionTitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (totalBadge) {
      totalBadge.textContent = filtered.length === enriched.length
        ? `${enriched.length} Total`
        : `${filtered.length} of ${enriched.length}`;
    }

    if (!filtered.length) {
      body.innerHTML = `<div class="p-8 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-slate-500">No submissions match your current filters.</div>`;
      return;
    }

    const groups = new Map();
    for (const item of filtered) {
      const key = `${item._track}|||${item._sessionTitle}`;
      if (!groups.has(key)) {
        groups.set(key, { track: item._track, title: item._sessionTitle, items: [], latestTs: 0 });
      }
      const g = groups.get(key);
      g.items.push(item);
      if (item._ts > g.latestTs) g.latestTs = item._ts;
    }

    const sortedGroups = Array.from(groups.values()).sort((a, b) => b.latestTs - a.latestTs);

    body.innerHTML = sortedGroups.map((g, idx) => `
      <details ${idx === 0 || sortedGroups.length <= 3 ? "open" : ""} class="group rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <summary class="cursor-pointer list-none px-4 py-3 bg-slate-50/90 dark:bg-slate-800/70 hover:bg-slate-100/80 dark:hover:bg-slate-800 flex flex-wrap items-center justify-between gap-2 transition">
          <div class="min-w-0 flex flex-wrap items-center gap-2">
            <span class="text-[10px] font-extrabold uppercase tracking-wide px-2 py-0.5 rounded-md bg-brand-charcoal text-white dark:bg-amber-600">${escapeHtml(g.track)}</span>
            <span class="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">${escapeHtml(g.title)}</span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <span class="text-[11px] font-extrabold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300">${g.items.length} Submission${g.items.length === 1 ? "" : "s"}</span>
            <span class="text-[10px] font-bold text-slate-400 group-open:rotate-180 transition-transform">&#9660;</span>
          </div>
        </summary>
        <div class="divide-y divide-slate-100 dark:divide-slate-800">
          ${g.items.map((item) => `
            <div class="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3 hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition">
              <div class="min-w-0 flex-1 space-y-1.5">
                <div class="flex flex-wrap items-center gap-2">
                  <span class="font-extrabold text-sm text-brand-charcoal dark:text-white">${escapeHtml(item.public_alias)}</span>
                  <span class="text-[11px] text-slate-400">${escapeHtml(item._dateLabel)}</span>
                </div>
                ${item._notes
                  ? `<p class="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">${escapeHtml(item._notes)}</p>`
                  : `<p class="text-[11px] italic text-slate-400">No written notes provided.</p>`
                }
              </div>
              <div class="shrink-0 flex items-center">
                ${item._signedUrl
                  ? `<a href="${escapeHtml(item._signedUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 text-[11px] font-extrabold transition max-w-[240px]">
                       <span class="truncate">${escapeHtml(item._fileName)}</span>
                       <span class="shrink-0">&#8599;</span>
                     </a>`
                  : `<span class="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-400">No File</span>`
                }
              </div>
            </div>
          `).join("")}
        </div>
      </details>
    `).join("");
  };

  trackSel?.addEventListener("change", () => {
    populateSessions(trackSel.value);
    renderGrouped();
  });
  sessionSel?.addEventListener("change", renderGrouped);
  searchInp?.addEventListener("input", renderGrouped);
  renderGrouped();
}

export async function openBulkEnrollModal(ctx) {
  const { supabase, dashboardState, escapeHtml, showToast, wireModalDismiss } = ctx;
  let modal = document.getElementById("adminBulkEnrollModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "adminBulkEnrollModal";
    modal.className = "fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center overflow-y-auto p-4";
    document.body.appendChild(modal);
  }

  const allTracks = getAllKnownTracks(ctx);
  const defaultTrack = allTracks.includes(dashboardState?.active_track) ? dashboardState.active_track : (allTracks[0] || "Masterclass 5");

  modal.classList.remove("hidden");
  wireModalDismiss(modal);

  modal.innerHTML = `
    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-lg w-full max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 shadow-2xl space-y-4">
      <div class="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div class="min-w-0">
          <h3 class="text-base font-extrabold">Bulk Enroll Founders into Cohort</h3>
          <p class="text-xs text-slate-600 dark:text-slate-400">Paste one or more registered member emails separated by commas or new lines.</p>
        </div>
        <button type="button" id="closeBulkEnrollBtn" class="shrink-0 text-xs font-bold px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700">Close</button>
      </div>

      <form id="adminBulkEnrollForm" class="space-y-3.5">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label for="bulkEnrollTrackSelect" class="block text-xs font-bold mb-1">Target Masterclass Cohort *</label>
            <select id="bulkEnrollTrackSelect" class="w-full text-xs font-bold px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
              ${allTracks.map(t => `<option value="${escapeHtml(t)}" ${t === defaultTrack ? "selected" : ""}>${escapeHtml(t)}</option>`).join("")}
            </select>
          </div>
          <div>
            <label for="bulkEnrollStatusSelect" class="block text-xs font-bold mb-1">Enrollment Status *</label>
            <select id="bulkEnrollStatusSelect" class="w-full text-xs font-bold px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
              <option value="active" selected>Active</option>
              <option value="graduated">Graduated</option>
            </select>
          </div>
        </div>

        <label class="flex items-center gap-2 text-xs font-semibold cursor-pointer select-none">
          <input id="bulkEnrollShowLbCheck" type="checkbox" checked class="rounded text-emerald-600" />
          <span>Show enrolled founders on this Masterclass leaderboard</span>
        </label>

        <div>
          <label for="bulkEnrollEmailsInput" class="block text-xs font-bold mb-1">Founder Email Addresses *</label>
          <textarea id="bulkEnrollEmailsInput" rows="5" required placeholder="founder1@company.com&#10;founder2@company.com, founder3@company.com"
            class="w-full text-xs font-mono px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800"></textarea>
        </div>

        <div id="bulkEnrollResultBox" class="hidden p-3 rounded-xl border text-xs space-y-1"></div>

        <div class="flex justify-end gap-2 pt-1">
          <button type="button" id="cancelBulkEnrollBtn" class="text-xs font-bold px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700">Cancel</button>
          <button type="submit" id="submitBulkEnrollBtn" class="text-xs font-extrabold px-5 py-2 rounded-xl bg-brand-charcoal dark:bg-amber-600 text-white hover:opacity-95">Enroll Founders</button>
        </div>
      </form>
    </div>
  `;

  document.getElementById("closeBulkEnrollBtn").onclick = () => modal.classList.add("hidden");
  document.getElementById("cancelBulkEnrollBtn").onclick = () => modal.classList.add("hidden");

  document.getElementById("adminBulkEnrollForm").onsubmit = async (e) => {
    e.preventDefault();
    const submitBtn = document.getElementById("submitBulkEnrollBtn");
    const resultBox = document.getElementById("bulkEnrollResultBox");
    const track = document.getElementById("bulkEnrollTrackSelect").value;
    const status = document.getElementById("bulkEnrollStatusSelect").value;
    const showOnLb = document.getElementById("bulkEnrollShowLbCheck").checked;
    const rawText = document.getElementById("bulkEnrollEmailsInput").value;

    const emails = Array.from(new Set(
      rawText
        .split(/[\s,;]+/)
        .map(s => s.trim().toLowerCase())
        .filter(Boolean)
    ));

    if (!emails.length) {
      showToast("Enter at least one email address.", true);
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = `Enrolling (${emails.length})...`;
    resultBox.classList.add("hidden");

    try {
      const { data: profiles, error: listErr } = await supabase.rpc("admin_list_profiles");
      if (listErr) throw listErr;

      const byEmail = new Map((profiles || []).map(p => [String(p.email || "").trim().toLowerCase(), p]));
      const enrolledList = [];
      const notFoundList = [];
      const failedList = [];

      for (const email of emails) {
        const profile = byEmail.get(email);
        if (!profile) {
          notFoundList.push(email);
          continue;
        }
        const { error: enrollErr } = await supabase.rpc("admin_set_member_enrollment", {
          p_target_user_id: profile.id,
          p_track_label: track,
          p_enrolled: true,
          p_status: status,
          p_show_on_leaderboard: showOnLb
        });
        if (enrollErr) {
          failedList.push(`${email} (${enrollErr.message})`);
        } else {
          enrolledList.push(email);
        }
      }

      Object.keys(sessionStorage)
        .filter(k => k.startsWith("passport_public_lb"))
        .forEach(k => sessionStorage.removeItem(k));

      if (window.__adminRosterOpen) {
        await loadAdminRoster(ctx);
      }

      const lines = [];
      if (enrolledList.length) {
        lines.push(`<div class="font-extrabold text-emerald-800 dark:text-emerald-300">✓ Enrolled ${enrolledList.length} member${enrolledList.length === 1 ? "" : "s"} into ${escapeHtml(track)} (${escapeHtml(status)}).</div>`);
      }
      if (notFoundList.length) {
        lines.push(`<div class="font-semibold text-amber-800 dark:text-amber-300">⚠ Not registered yet (${notFoundList.length}): ${escapeHtml(notFoundList.join(", "))}</div>`);
      }
      if (failedList.length) {
        lines.push(`<div class="font-semibold text-red-700 dark:text-red-400">✕ Failed (${failedList.length}): ${escapeHtml(failedList.join("; "))}</div>`);
      }

      resultBox.className = "p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 text-xs space-y-1";
      resultBox.innerHTML = lines.join("");

      if (enrolledList.length && !notFoundList.length && !failedList.length) {
        modal.classList.add("hidden");
        showToast(`Enrolled ${enrolledList.length} founder${enrolledList.length === 1 ? "" : "s"} into ${track}!`);
      } else if (enrolledList.length) {
        showToast(`Enrolled ${enrolledList.length} of ${emails.length} emails into ${track}.`);
      }
    } catch (err) {
      showToast(err.message || "Bulk enrollment failed.", true);
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "Enroll Founders";
    }
  };
}

export async function loadAdminOutcomesReport(ctx) {
  const { supabase, escapeHtml } = ctx;
  const container = document.getElementById("adminOutcomesList");
  if (!container) return;

  const allTracks = getAllKnownTracks(ctx);
  let selectedTrack = "ALL";
  let onlyPositive = true;

  const { data, error } = await supabase.rpc("admin_list_survey_outcomes", { p_track_label: null });
  if (error) {
    container.innerHTML = `<p class="text-xs text-red-700 font-semibold">${escapeHtml(error.message)}</p>`;
    return;
  }

  const rows = data || [];

  const renderOutcomes = () => {
    // Cohort-wide rows (used for true NPS across ALL submitted surveys in the selected Masterclass)
    const cohortRows = rows.filter(r => selectedTrack === "ALL" || r.track_label === selectedTrack);

    // Filtered rows for the itemized list below
    const filtered = cohortRows.filter(r => {
      if (onlyPositive && r.cash_receipts_trend !== "higher" && Number(r.new_ft_hires_count || 0) <= 0) return false;
      return true;
    });

    const higherCount = cohortRows.filter(r => r.cash_receipts_trend === "higher").length;
    const totalHires = cohortRows.reduce((acc, r) => acc + Math.max(0, Number(r.new_ft_hires_count || 0)), 0);

    // Standard NPS = ((Promoters [9-10] - Detractors [0-6]) / Total Respondents) * 100
    const npsRows = cohortRows.filter(r => r.nps_score !== null && r.nps_score !== undefined && !Number.isNaN(Number(r.nps_score)));
    const totalNpsResponses = npsRows.length;
    const promoters = npsRows.filter(r => Number(r.nps_score) >= 9).length;
    const detractors = npsRows.filter(r => Number(r.nps_score) <= 6).length;
    const npsValue = totalNpsResponses > 0
      ? Math.round(((promoters - detractors) / totalNpsResponses) * 100)
      : null;

    const npsDisplay = npsValue === null ? "—" : (npsValue > 0 ? `+${npsValue}` : `${npsValue}`);
    const npsBadgeClass = npsValue === null
      ? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
      : npsValue >= 50
        ? "bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300"
        : npsValue >= 0
          ? "bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
          : "bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300";

    container.innerHTML = `
      <div class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <span class="px-2.5 py-1 rounded-full font-extrabold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">Higher Cash Receipts: ${higherCount}</span>
            <span class="px-2.5 py-1 rounded-full font-extrabold bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">New FT W-2 Hires: ${totalHires}</span>
            <span title="Net Promoter Score across ${totalNpsResponses} submitted survey${totalNpsResponses === 1 ? "" : "s"} (${promoters} Promoters, ${detractors} Detractors)"
              class="px-2.5 py-1 rounded-full font-extrabold ${npsBadgeClass}">
              NPS: ${npsDisplay} <span class="font-semibold opacity-80">(${totalNpsResponses} survey${totalNpsResponses === 1 ? "" : "s"})</span>
            </span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <select id="outcomesTrackFilter" aria-label="Filter outcomes by Masterclass" class="text-xs font-bold px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
              <option value="ALL" ${selectedTrack === "ALL" ? "selected" : ""}>All Cohorts</option>
              ${allTracks.map(t => `<option value="${escapeHtml(t)}" ${selectedTrack === t ? "selected" : ""}>${escapeHtml(t)}</option>`).join("")}
            </select>
            <label class="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
              <input id="outcomesPositiveOnlyCheck" type="checkbox" ${onlyPositive ? "checked" : ""} class="rounded text-emerald-600" />
              <span>Growth Only</span>
            </label>
          </div>
        </div>

        <div class="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-950/40">
          ${filtered.length === 0
            ? `<div class="p-4 text-xs text-slate-600 dark:text-slate-400">No survey outcome records match this filter yet.</div>`
            : filtered.map(r => {
                const sessDate = new Date(r.session_starts_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
                const trendMap = {
                  higher: `<span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">↑ Higher 7-Day Cash Receipts</span>`,
                  same: `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">→ Same Cash Receipts</span>`,
                  lower: `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">↓ Lower Cash Receipts</span>`,
                  none: `<span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">No Receipts Either Period</span>`,
                  unsure: `<span class="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">Receipts: Not Sure</span>`
                };
                const trendBadge = trendMap[r.cash_receipts_trend] || "";
                const hiresVal = Number(r.new_ft_hires_count || 0);
                const hiresBadge = hiresVal > 0
                  ? `<span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">+${hiresVal} New FT W-2 Hire${hiresVal === 1 ? "" : "s"}</span>`
                  : "";
                return `
                  <div class="px-3.5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div class="min-w-0 space-y-1">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="text-xs font-extrabold">${escapeHtml(r.public_alias)}</span>
                        <span class="text-[11px] text-slate-500">(${escapeHtml(r.email)})</span>
                      </div>
                      <div class="text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                        ${escapeHtml(r.track_label)} • ${escapeHtml(r.session_title)} • Week of ${escapeHtml(sessDate)}
                      </div>
                    </div>
                    <div class="flex flex-wrap items-center gap-1.5 shrink-0">
                      ${trendBadge}
                      ${hiresBadge}
                    </div>
                  </div>
                `;
              }).join("")
          }
        </div>
      </div>
    `;

    document.getElementById("outcomesTrackFilter")?.addEventListener("change", (e) => {
      selectedTrack = e.target.value;
      renderOutcomes();
    });
    document.getElementById("outcomesPositiveOnlyCheck")?.addEventListener("change", (e) => {
      onlyPositive = e.target.checked;
      renderOutcomes();
    });
  };

  renderOutcomes();
}

function csvEscapeCell(val) {
  if (val === null || val === undefined) return '""';
  const str = typeof val === "object" ? JSON.stringify(val) : String(val);
  return `"${str.replace(/"/g, '""')}"`;
}

export function openActivityExportModal(ctx) {
  const { supabase, showToast, wireModalDismiss } = ctx;
  let modal = document.getElementById("adminExportCsvModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "adminExportCsvModal";
    modal.className = "fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center overflow-y-auto p-4";
    document.body.appendChild(modal);
  }

  const today = new Date();
  const thirtyDaysAgo = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);
  const pad = n => String(n).padStart(2, "0");
  const fmtDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

  modal.classList.remove("hidden");
  wireModalDismiss(modal);

  modal.innerHTML = `
    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full max-h-[calc(100dvh-2rem)] overflow-y-auto p-6 shadow-2xl space-y-4">
      <div class="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
        <div class="min-w-0">
          <h3 class="text-base font-extrabold">Export Full Activity Ledger (CSV)</h3>
          <p class="text-xs text-slate-600 dark:text-slate-400">Exports all sign-ups, logins, check-ins, full verbatim survey responses, Activity uploads, point adjustments, and cohort updates.</p>
        </div>
        <button type="button" id="closeExportCsvBtn" class="shrink-0 text-xs font-bold px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700">Close</button>
      </div>

      <form id="adminExportCsvForm" class="space-y-3.5">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label for="exportStartDate" class="block text-xs font-bold mb-1">Start Date (PT) *</label>
            <input id="exportStartDate" type="date" required value="${fmtDate(thirtyDaysAgo)}" class="w-full text-xs font-bold px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </div>
          <div>
            <label for="exportEndDate" class="block text-xs font-bold mb-1">End Date (PT) *</label>
            <input id="exportEndDate" type="date" required value="${fmtDate(today)}" class="w-full text-xs font-bold px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
          </div>
        </div>

        <div class="flex flex-wrap gap-1.5 text-[11px]">
          <button type="button" data-range-days="7" class="csv-preset-btn font-bold px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-brand-charcoal">Last 7 Days</button>
          <button type="button" data-range-days="30" class="csv-preset-btn font-bold px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-brand-charcoal">Last 30 Days</button>
          <button type="button" data-range-days="3650" class="csv-preset-btn font-bold px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:border-brand-charcoal">All Time</button>
        </div>

        <div class="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 space-y-2">
          <div class="text-[11px] font-extrabold uppercase tracking-wider text-amber-800 dark:text-amber-300">Test Overrides (Timers Untouched)</div>
          <label class="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            Force Check-in Open
          </label>
          <label class="flex items-center gap-2 text-xs font-semibold cursor-pointer">
            Force Survey Open
          </label>
        </div>
        <div class="flex justify-end gap-2 pt-2">
          <button type="button" id="cancelExportCsvBtn" class="text-xs font-bold px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700">Cancel</button>
          <button type="submit" id="runExportCsvBtn" class="text-xs font-extrabold px-5 py-2 rounded-xl bg-brand-charcoal dark:bg-amber-600 text-white hover:opacity-95">Download CSV</button>
        </div>
      </form>
    </div>
  `;

  document.getElementById("closeExportCsvBtn").onclick = () => modal.classList.add("hidden");
  document.getElementById("cancelExportCsvBtn").onclick = () => modal.classList.add("hidden");

  modal.querySelectorAll(".csv-preset-btn").forEach(btn => {
    btn.onclick = () => {
      const days = Number(btn.getAttribute("data-range-days"));
      const now = new Date();
      const start = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
      document.getElementById("exportStartDate").value = fmtDate(start);
      document.getElementById("exportEndDate").value = fmtDate(now);
    };
  });

  document.getElementById("adminExportCsvForm").onsubmit = async (e) => {
    e.preventDefault();
    const btn = document.getElementById("runExportCsvBtn");
    btn.disabled = true;
    btn.textContent = "Generating CSV...";

    try {
      const startVal = document.getElementById("exportStartDate").value;
      const endVal = document.getElementById("exportEndDate").value;
      const startIso = new Date(`${startVal}T00:00:00`).toISOString();
      const endIso = new Date(`${endVal}T23:59:59.999`).toISOString();

      const { data, error } = await supabase.rpc("admin_export_activity_csv", {
        p_start_at: startIso,
        p_end_at: endIso
      });
      if (error) throw error;

      const rows = data || [];
      if (!rows.length) {
        showToast("No activity records found in that date range.", true);
        return;
      }

      const headers = [
        "occurred_at_utc",
        "occurred_at_pacific",
        "event_type",
        "user_id",
        "public_alias",
        "company_name",
        "email",
        "track_label",
        "session_id",
        "session_title",
        "points_delta",
        "verbatim_response",
        "metadata_json"
      ];

      const ptFmt = new Intl.DateTimeFormat("en-US", {
        timeZone: "America/Los_Angeles",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true
      });

      const csvLines = [headers.join(",")];
      for (const r of rows) {
        const ptTime = r.occurred_at ? ptFmt.format(new Date(r.occurred_at)) : "";
        csvLines.push([
          csvEscapeCell(r.occurred_at),
          csvEscapeCell(ptTime),
          csvEscapeCell(r.event_type),
          csvEscapeCell(r.user_id),
          csvEscapeCell(r.public_alias),
          csvEscapeCell(r.company_name),
          csvEscapeCell(r.email),
          csvEscapeCell(r.track_label),
          csvEscapeCell(r.session_id),
          csvEscapeCell(r.session_title),
          csvEscapeCell(r.points_delta),
          csvEscapeCell(r.verbatim_response),
          csvEscapeCell(r.metadata)
        ].join(","));
      }

      // UTF-8 BOM ensures Excel opens accented characters and verbatim paragraphs cleanly
      const blob = new Blob(["\uFEFF" + csvLines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `passport-activity-${startVal}-to-${endVal}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);

      modal.classList.add("hidden");
      showToast(`Exported ${rows.length} activity records to CSV!`);
    } catch (err) {
      showToast(err.message || "Could not export activity CSV.", true);
    } finally {
      btn.disabled = false;
      btn.textContent = "Download CSV";
    }
  };
}

export async function loadAdminModuleCompletions(ctx) {
  const { supabase, SUPABASE_URL, SUPABASE_ANON_KEY, dashboardState, escapeHtml, showToast } = ctx;
  const container = document.getElementById("adminCompletionsMatrixList");
  if (!container) return;

  const allTracks = getAllKnownTracks(ctx);
  let selectedTrack = allTracks.includes(dashboardState?.active_track) ? dashboardState.active_track : (allTracks[0] || "ALL");
  let searchQuery = "";
  let onlyComplete = false;

  const { data, error } = await supabase.rpc("admin_list_module_completions", { p_track_label: null });
  if (error) {
    container.innerHTML = `<p class="text-xs text-red-700 font-semibold">${escapeHtml(error.message)}</p>`;
    return;
  }

  const rows = data || [];

  const stepBadge = (ok, label) => ok
    ? `<span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">${escapeHtml(label)} \u2713</span>`
    : `<span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">${escapeHtml(label)}</span>`;

  const renderMatrix = () => {
    const filtered = rows.filter((r) => {
      if (selectedTrack !== "ALL" && r.track_label !== selectedTrack) return false;
      if (onlyComplete && !r.completed_at) return false;
      if (searchQuery) {
        const hay = `${r.public_alias || ""} ${r.email || ""} ${r.session_title || ""}`.toLowerCase();
        if (!hay.includes(searchQuery)) return false;
      }
      return true;
    });

    const totalComplete = filtered.filter((r) => Boolean(r.completed_at)).length;
    const totalEmailed = filtered.filter((r) => Boolean(r.email_dispatched_at)).length;

    container.innerHTML = `
      <div class="space-y-3">
        <div class="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <span class="px-2.5 py-1 rounded-full font-extrabold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">Completed: ${totalComplete}</span>
            <span class="px-2.5 py-1 rounded-full font-extrabold bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">Emails Sent: ${totalEmailed}</span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <input id="matrixSearchInput" type="search" value="${escapeHtml(searchQuery)}" placeholder="Search founder or module..." class="text-xs px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 min-w-[180px]" />
            <select id="matrixTrackFilter" class="text-xs font-bold px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800">
              <option value="ALL" ${selectedTrack === "ALL" ? "selected" : ""}>All Cohorts</option>
              ${allTracks.map((t) => `<option value="${escapeHtml(t)}" ${selectedTrack === t ? "selected" : ""}>${escapeHtml(t)}</option>`).join("")}
            </select>
            <label class="flex items-center gap-1.5 text-[11px] font-semibold cursor-pointer">
              <input id="matrixCompleteOnlyCheck" type="checkbox" ${onlyComplete ? "checked" : ""} class="rounded text-emerald-600" />
              <span>Only 5/5 Completed</span>
            </label>
          </div>
        </div>

        <div class="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-950/40">
          ${filtered.length === 0
            ? `<div class="p-4 text-xs text-slate-600 dark:text-slate-400">No module records match your current filter.</div>`
            : filtered.map((r) => {
                const count = [r.zoom_joined, r.checked_in, r.workbook_downloaded, r.survey_done, r.activity_work_done].filter(Boolean).length;
                const isDone = Boolean(r.completed_at);
                const cleanSess = String(r.session_title || "").replace(/^Passport Community\s+/i, "");
                return `
                  <div class="px-3.5 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                    <div class="min-w-0 space-y-1">
                      <div class="flex flex-wrap items-center gap-1.5">
                        <span class="text-xs font-extrabold text-brand-charcoal dark:text-white">${escapeHtml(r.public_alias)}</span>
                        <span class="text-[11px] text-slate-500">(${escapeHtml(r.email)})</span>
                        <span class="text-[10px] font-extrabold px-2 py-0.5 rounded-full ${isDone ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300" : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"}">${count}/5 Steps</span>
                      </div>
                      <div class="text-[11px] font-semibold text-slate-600 dark:text-slate-400 truncate">${escapeHtml(r.track_label)} \u2022 ${escapeHtml(cleanSess)}</div>
                      <div class="flex flex-wrap items-center gap-1 pt-0.5">
                        ${stepBadge(r.zoom_joined, "Zoom")}
                        ${stepBadge(r.checked_in, "Check-In")}
                        ${stepBadge(r.workbook_downloaded, "Workbook")}
                        ${stepBadge(r.survey_done, "Survey")}
                        ${stepBadge(r.activity_work_done, "Activity")}
                      </div>
                    </div>

                    <div class="flex items-center gap-2 shrink-0">
                      ${isDone
                        ? `
                          <span class="text-[11px] font-bold ${r.email_dispatched_at ? "text-emerald-700 dark:text-emerald-400" : "text-amber-700 dark:text-amber-400"}">
                            ${r.email_dispatched_at ? "Emailed \u2713" : "Email Pending"}
                          </span>
                          <button type="button" data-resend-uid="${escapeHtml(r.user_id)}" data-resend-sid="${escapeHtml(r.session_id)}" data-resend-alias="${escapeHtml(r.public_alias)}"
                            class="resend-completion-email-btn text-[11px] font-extrabold px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-brand-charcoal transition">
                            ${r.email_dispatched_at ? "Resend Email" : "Send Email"}
                          </button>
                        `
                        : `<span class="text-[11px] text-slate-400 italic">In progress</span>`
                      }
                    </div>
                  </div>
                `;
              }).join("")
          }
        </div>
      </div>
    `;

    document.getElementById("matrixSearchInput")?.addEventListener("input", (e) => {
      searchQuery = e.target.value.trim().toLowerCase();
      renderMatrix();
      const inp = document.getElementById("matrixSearchInput");
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });

    document.getElementById("matrixTrackFilter")?.addEventListener("change", (e) => {
      selectedTrack = e.target.value;
      renderMatrix();
    });

    document.getElementById("matrixCompleteOnlyCheck")?.addEventListener("change", (e) => {
      onlyComplete = e.target.checked;
      renderMatrix();
    });

    container.querySelectorAll(".resend-completion-email-btn").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const uid = btn.getAttribute("data-resend-uid");
        const sid = btn.getAttribute("data-resend-sid");
        const alias = btn.getAttribute("data-resend-alias");
        btn.disabled = true;
        btn.textContent = "Sending...";
        try {
          const { data: sessData } = await supabase.auth.getSession();
          const res = await fetch(`${SUPABASE_URL}/functions/v1/send-module-completion-email`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              apikey: SUPABASE_ANON_KEY,
              Authorization: `Bearer ${sessData.session?.access_token}`
            },
            body: JSON.stringify({ user_id: uid, session_id: sid, force_resend: true })
          });
          const out = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(out.error || "Failed to send confirmation email");
          showToast(`Confirmation email sent to ${alias}!`);
          await loadAdminModuleCompletions(ctx);
        } catch (err) {
          showToast(err.message || "Could not send email.", true);
          btn.disabled = false;
          btn.textContent = "Resend Email";
        }
      });
    });
  };

  renderMatrix();
}

export async function openAdminAuditExportModal(ctx) {
  const { supabase, escapeHtml, wireModalDismiss } = ctx;
  let modal = document.getElementById("adminAuditExportModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "adminAuditExportModal";
    modal.className = "fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4";
    document.body.appendChild(modal);
    wireModalDismiss(modal);
  }
  const today = new Date().toISOString().slice(0, 10);
  const thirtyAgo = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);

  modal.innerHTML = `
    <div class="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
      <div class="flex items-start justify-between gap-3">
        <div>
          <h3 class="text-base font-extrabold text-brand-charcoal dark:text-white">Export Activity Audit (CSV)</h3>
          <p class="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Includes accounts created, logins, Zoom clicks, check-ins, downloads, surveys, Activities, and points.</p>
        </div>
        <button type="button" id="closeAuditExportBtn" class="text-xs font-bold px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700">Close</button>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <div>
          <label class="block text-xs font-bold mb-1">Start Date</label>
          <input id="auditStartDate" type="date" value="${escapeHtml(thirtyAgo)}" class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
        </div>
        <div>
          <label class="block text-xs font-bold mb-1">End Date</label>
          <input id="auditEndDate" type="date" value="${escapeHtml(today)}" class="w-full text-xs px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800" />
        </div>
      </div>
      <p id="auditExportStatus" class="text-xs text-slate-500 min-h-[1rem]"></p>
      <div class="flex justify-end gap-2">
        <button type="button" id="cancelAuditExportBtn" class="text-xs font-bold px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700">Cancel</button>
        <button type="button" id="runAuditExportBtn" class="text-xs font-extrabold px-4 py-2 rounded-xl bg-brand-charcoal dark:bg-amber-600 text-white">Download CSV</button>
      </div>
    </div>
  `;
  modal.classList.remove("hidden");

  const close = () => modal.classList.add("hidden");
  document.getElementById("closeAuditExportBtn")?.addEventListener("click", close);
  document.getElementById("cancelAuditExportBtn")?.addEventListener("click", close);

  document.getElementById("runAuditExportBtn")?.addEventListener("click", async () => {
    const startVal = document.getElementById("auditStartDate")?.value;
    const endVal = document.getElementById("auditEndDate")?.value;
    const statusEl = document.getElementById("auditExportStatus");
    const runBtn = document.getElementById("runAuditExportBtn");
    if (!startVal || !endVal) {
      statusEl.textContent = "Please choose both a start and end date.";
      return;
    }
    runBtn.disabled = true;
    statusEl.textContent = "Generating audit report...";
    try {
      const startIso = new Date(startVal + "T00:00:00Z").toISOString();
      const endIso = new Date(endVal + "T23:59:59Z").toISOString();
      const { data, error } = await supabase.rpc("admin_export_activity_audit", {
        p_start_date: startIso,
        p_end_date: endIso
      });
      if (error) throw error;
      if (!data || !data.length) {
        statusEl.textContent = "No activity found between those dates.";
        runBtn.disabled = false;
        return;
      }
      const csvCell = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const headers = ["Event Time", "Event Type", "Company", "Email", "Cohort", "Session ID", "Session Title", "Points Awarded", "Details"];
      const rows = data.map((r) => [
        r.event_time, r.event_type, r.company_alias, r.email, r.track_label,
        r.session_id, r.session_title, r.points_awarded, r.details
      ].map(csvCell).join(","));
      const csv = [headers.map(csvCell).join(","), ...rows].join("\r\n");
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `passport-activity-audit-${startVal}-to-${endVal}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      statusEl.textContent = `Downloaded ${data.length} records!`;
    } catch (err) {
      statusEl.textContent = err.message || "Export failed.";
    } finally {
      runBtn.disabled = false;
    }
});
}

/* === ADMIN LIVE POLL MODAL (Mentimeter-style, RPC-only) === */
export async function openLivePollModal(ctx) {
  let modal = document.getElementById("adminLivePollModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "adminLivePollModal";
    modal.className = "fixed inset-0 z-50 bg-slate-950/75 flex items-end sm:items-center justify-center p-0 sm:p-4";
    modal.innerHTML = `
      <div class="bg-white dark:bg-slate-900 rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[calc(100dvh-1rem)] overflow-y-auto p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
        <div class="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div>
            <h3 class="text-base sm:text-lg font-extrabold">Live Session Poll</h3>
            <p class="text-xs text-slate-500 dark:text-slate-400">Launch a real-time vote for Most Helpful Member (+200 pts &amp; Badge).</p>
          </div>
          <button type="button" id="closeAdminLpBtn" class="text-slate-400 text-2xl font-bold leading-none">&times;</button>
        </div>

        <div id="adminLpActiveBox" class="hidden p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <span class="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-200 text-amber-900">
              <span class="w-1.5 h-1.5 rounded-full bg-amber-600 animate-pulse"></span> Active Now
            </span>
            <span id="adminLpActivePts" class="text-xs font-extrabold text-amber-800 dark:text-amber-300"></span>
          </div>
          <p id="adminLpActiveTitle" class="text-sm font-extrabold text-slate-900 dark:text-white"></p>
          <div class="flex flex-wrap gap-2">
            <a id="adminLpPresentLink" href="./present.html" target="_blank" rel="noopener"
              class="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-extrabold hover:opacity-90 transition">
              Open Zoom Presentation ↗
            </a>
            <button type="button" id="adminLpCloseBtn"
              class="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold transition">
              Close Poll &amp; Award Winner
            </button>
          </div>
        </div>

        <form id="adminLpCreateForm" class="space-y-3">
          <div>
            <label for="adminLpTitleInput" class="block text-xs font-bold mb-1">Poll Question *</label>
            <input id="adminLpTitleInput" type="text" maxlength="100" required
              value="Most Helpful at Today's Session"
              class="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div>
              <label for="adminLpSessionIdInput" class="block text-xs font-bold mb-1">Session *</label>
              <select id="adminLpSessionIdInput" required
                class="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold">
                <option value="">Loading sessions...</option>
              </select>
            </div>
            <div>
              <label for="adminLpBonusInput" class="block text-xs font-bold mb-1">Bonus Points *</label>
              <input id="adminLpBonusInput" type="number" min="0" max="1000" value="200" required
                class="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm" />
            </div>
          </div>
          <label class="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 cursor-pointer">
            <div class="min-w-0">
              <div class="text-xs font-bold text-slate-900 dark:text-white">Checked-In Only</div>
              <div class="text-[11px] text-slate-500 dark:text-slate-400">Off = all enrolled. On = checked into this session.</div>
            </div>
            <input id="adminLpCheckedInOnly" type="checkbox" class="rounded border-slate-300 text-amber-600 focus:ring-amber-500" />
          </label>
          <p id="adminLpMsg" class="hidden text-xs font-semibold text-emerald-700 dark:text-emerald-400"></p>
          <div class="flex justify-end gap-2 pt-1">
            <button type="button" id="cancelAdminLpBtn" class="px-4 py-2 rounded-xl text-xs font-semibold">Cancel</button>
            <button type="submit" id="launchAdminLpBtn" class="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold transition">
              Launch Live Poll
            </button>
          </div>
        </form>
      </div>
    `;
    document.body.appendChild(modal);
    document.getElementById("closeAdminLpBtn").onclick = () => modal.classList.add("hidden");
    document.getElementById("cancelAdminLpBtn").onclick = () => modal.classList.add("hidden");
  }

  const sb = ctx?.sb || ctx?.supabase || ctx?.client || (typeof ctx?.ensureSupabase === "function" ? await ctx.ensureSupabase() : null);
  const activeBox = document.getElementById("adminLpActiveBox");
  const msgEl = document.getElementById("adminLpMsg");
  msgEl.classList.add("hidden");
  modal.classList.remove("hidden");

  async function refreshActivePoll() {
    if (!sb) return;
    const { data: openPoll } = await sb.rpc("get_open_live_poll");
    if (openPoll?.id) {
      activeBox.classList.remove("hidden");
      document.getElementById("adminLpActiveTitle").textContent = openPoll.title;
      document.getElementById("adminLpActivePts").textContent = `+${Number(openPoll.bonus_points || 200)} pts`;
      document.getElementById("adminLpPresentLink").href = `./present.html?poll=${encodeURIComponent(openPoll.id)}`;
      document.getElementById("adminLpCloseBtn").onclick = async () => {
        const { data: res, error } = await sb.rpc("close_live_poll", { p_poll_id: openPoll.id });
        if (!error) {
          const ab = document.getElementById("adminLpActiveBox");
          if (ab) ab.classList.add("hidden");
          const lb = document.getElementById("launchAdminLpBtn");
          if (lb) { lb.disabled = false; lb.textContent = "Launch Live Poll"; lb.title = ""; }
          if (typeof window.__loadAdminLpHistory === "function") await window.__loadAdminLpHistory();
        }
        if (!error) {
          activeBox.classList.add("hidden");
          const lb = document.getElementById("launchAdminLpBtn");
          if (lb) { lb.disabled = false; lb.textContent = "Launch Live Poll"; lb.title = ""; }
          if (typeof window.__loadAdminLpHistory === "function") { await window.__loadAdminLpHistory(); }
        }
        if (error) {
          msgEl.textContent = error.message || "Failed to close poll.";
          msgEl.className = "text-xs font-semibold text-red-600";
          msgEl.classList.remove("hidden");
          return;
        }
        msgEl.textContent = `Poll closed! Votes tallied: ${res?.votes ?? 0}.`;
        msgEl.className = "text-xs font-semibold text-emerald-700 dark:text-emerald-400";
        msgEl.classList.remove("hidden");
        activeBox.classList.add("hidden");
      };
    } else {
      activeBox.classList.add("hidden");
    }
  }

  // Populate Session dropdown from loaded sessions in ctx (no direct .from() call)
  const sessSel = document.getElementById("adminLpSessionIdInput");
  if (sessSel) {
    let sessions = Array.isArray(ctx?.sessions) ? ctx.sessions : (Array.isArray(window.__allSessions) ? window.__allSessions : []);
    if (!sessions.length && sb) {
      try {
        const { data } = await sb.rpc("get_admin_sessions");
        if (Array.isArray(data)) sessions = data;
      } catch (_) {}
    }
    if (sessions.length) {
      const sorted = [...sessions].sort((a, b) => new Date(a.starts_at || 0) - new Date(b.starts_at || 0));
      const activeId = sorted.find((s) => s.is_active || s.status === "active")?.id || sorted[0].id;
      sessSel.innerHTML = sorted.map((s) => {
        const dt = s.starts_at ? new Date(s.starts_at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Los_Angeles" }) : "";
        const label = `${s.title || s.track || "Session"}${dt ? " (" + dt + ")" : ""}${s.is_active ? " — Active" : ""}`;
        return `<option value="${escapeHtmlLocal(s.id)}" ${s.id === activeId ? "selected" : ""}>${escapeHtmlLocal(label)}</option>`;
      }).join("");
    } else {
      sessSel.innerHTML = `<option value="">No sessions found — select or add one in Masterclass Sessions</option>`;
    }
  }

  await refreshActivePoll();
  if (typeof window.__loadAdminLpHistory === "function") {
    await window.__loadAdminLpHistory();
  }

    const form = document.getElementById("adminLpCreateForm");
  const launchBtn = document.getElementById("launchAdminLpBtn");
  const doLaunch = async (e) => {
    if (e) e.preventDefault();
    const sessId = document.getElementById("adminLpSessionIdInput")?.value?.trim() || "";
    const title = document.getElementById("adminLpTitleInput")?.value?.trim() || "Most Helpful at Today's Session";
    const bonusPts = Number(document.getElementById("adminLpBonusInput")?.value) || 200;
    const checkedInOnly = !!document.getElementById("adminLpCheckedInOnly")?.checked;

    if (!sessId) {
      msgEl.textContent = "Please select a session from the dropdown first.";
      msgEl.className = "text-xs font-semibold text-red-600";
      msgEl.classList.remove("hidden");
      return;
    }
    if (!sb) {
      msgEl.textContent = "Supabase client not ready. Please refresh the page.";
      msgEl.className = "text-xs font-semibold text-red-600";
      msgEl.classList.remove("hidden");
      return;
    }

    if (launchBtn) { launchBtn.disabled = true; launchBtn.textContent = "Launching..."; }
    try {
      const { data: created, error } = await sb.rpc("create_live_poll", {
        p_session_id: sessId,
        p_title: title,
        p_bonus_points: bonusPts,
        p_checked_in_only: checkedInOnly
      });
      if (error) throw error;
      msgEl.textContent = `Live poll launched! ID: ${created?.id || "ok"}`;
      msgEl.className = "text-xs font-semibold text-emerald-700 dark:text-emerald-400";
      msgEl.classList.remove("hidden");
      await refreshActivePoll();

  // Disable launch button while a poll is open
  const syncLaunchLock = () => {
    const activeBox = document.getElementById("adminLpActiveBox");
    const isActive = activeBox && !activeBox.classList.contains("hidden");
    const lb = document.getElementById("launchAdminLpBtn");
    if (lb) {
      lb.disabled = !!isActive;
      lb.title = isActive ? "Close the active poll before launching a new one." : "";
    }
  };
  syncLaunchLock();

  window.__loadAdminLpHistory = async () => { // Render Past Poll Results history
  let histEl = document.getElementById("adminLpHistory");
  if (!histEl && form && form.parentElement) {
    histEl = document.createElement("div");
    histEl.id = "adminLpHistory";
    histEl.className = "mt-4 pt-3 border-t border-slate-200 dark:border-slate-700";
    form.parentElement.appendChild(histEl);
  }
  if (histEl && sb) {
    const { data: hist } = await sb.rpc("get_live_poll_history");
    const rows = Array.isArray(hist) ? hist : [];
    if (!rows.length) {
      histEl.innerHTML = `<div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Past Poll Results</div><p class="text-xs text-slate-500 mt-1">No closed polls yet.</p>`;
    } else {
      histEl.innerHTML = `
        <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">Past Poll Results</div>
        <div class="space-y-2 max-h-44 overflow-y-auto pr-1">
          ${rows.map((r) => `
            <div class="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
              <div class="min-w-0">
                <div class="font-bold truncate">${r.title || "Live Poll"} <span class="text-slate-400 font-normal">(${r.session_id || ""})</span></div>
                <div class="text-[11px] text-slate-500">Winner: <span class="font-semibold text-emerald-700 dark:text-emerald-400">${r.winner_name || "N/A"}</span> • ${r.total_votes || 0} ${Number(r.total_votes) === 1 ? "vote" : "votes"}</div>
              </div>
              <div class="flex items-center gap-1.5 shrink-0">
                <button type="button" data-votes-poll="${r.id}" class="lp-votes-btn px-2 py-1 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold hover:bg-amber-100">Votes</button>
                <a href="./present.html?poll=${r.id}" target="_blank" rel="noopener" class="px-2 py-1 rounded bg-slate-900 text-white text-[10px] font-bold hover:bg-slate-700">View ↗</a>
                <button type="button" data-del-poll="${r.id}" class="lp-del-btn px-2 py-1 rounded bg-red-50 text-red-600 border border-red-200 text-[10px] font-bold hover:bg-red-100">Delete</button>
              </div>
            </div>
          `).join("")}
        </div>`;
      histEl.querySelectorAll(".lp-votes-btn").forEach((btn) => {
        btn.onclick = async () => {
          const pid = btn.dataset.votesPoll;
          const row = btn.closest("div.flex.items-center.justify-between");
          const existing = row?.nextElementSibling?.classList?.contains("lp-votes-drawer") ? row.nextElementSibling : null;
          if (existing) { existing.remove(); return; }
          btn.disabled = true;
          const { data: details } = await sb.rpc("get_live_poll_votes_detail", { p_poll_id: pid });
          btn.disabled = false;
          const drawer = document.createElement("div");
          drawer.className = "lp-votes-drawer px-3 py-2 -mt-1 rounded-b-lg bg-white dark:bg-slate-900 border border-t-0 border-slate-200 dark:border-slate-700 text-[11px] space-y-1";
          const list = Array.isArray(details) ? details : [];
          drawer.innerHTML = list.length
            ? list.map((d) => `<div><span class="font-semibold">${d.voter_name}</span> <span class="text-slate-400">→</span> <span class="font-semibold text-emerald-700 dark:text-emerald-400">${d.nominee_name}</span></div>`).join("")
            : `<div class="text-slate-400">No individual vote records found.</div>`;
          row?.after(drawer);
        };
      });
      histEl.querySelectorAll(".lp-del-btn").forEach((btn) => {
        btn.onclick = async () => {
          const pid = btn.dataset.delPoll;
          if (!pid) return;
          btn.disabled = true;
          btn.textContent = "...";
          await sb.rpc("delete_live_poll", { p_poll_id: pid });
          btn.closest("div.flex.items-center.justify-between")?.remove();
        };
      });
  };
  await window.__loadAdminLpHistory();
    }
  }
    } catch (err) {
      console.error("create_live_poll error:", err);
      msgEl.textContent = err?.message || "Could not launch poll. Check console.";
      msgEl.className = "text-xs font-semibold text-red-600";
      msgEl.classList.remove("hidden");
    } finally {
      if (launchBtn) {
        const ab = document.getElementById("adminLpActiveBox");
        const isOpen = ab && !ab.classList.contains("hidden");
        launchBtn.disabled = !!isOpen;
        launchBtn.textContent = isOpen ? "Poll Active" : "Launch Live Poll";
      }
    }
  };
  if (form) form.onsubmit = doLaunch;
  if (launchBtn) launchBtn.onclick = doLaunch;
  // Always load Past Poll Results immediately on modal open (not only after launching)
  (async () => {
    let histEl = document.getElementById("adminLpHistory");
    if (!histEl && form && form.parentElement) {
      histEl = document.createElement("div");
      histEl.id = "adminLpHistory";
      histEl.className = "mt-4 pt-3 border-t border-slate-200 dark:border-slate-700";
      form.parentElement.appendChild(histEl);
    }
    if (!histEl || !sb) return;
    const { data: hist } = await sb.rpc("get_live_poll_history");
    const rows = Array.isArray(hist) ? hist : [];
    if (!rows.length) {
      histEl.innerHTML = `<div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Past Poll Results</div><p class="text-xs text-slate-500 mt-1">No closed polls yet.</p>`;
      return;
    }
    histEl.innerHTML = `
      <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">Past Poll Results</div>
      <div class="space-y-2 max-h-44 overflow-y-auto pr-1">
        ${rows.map((r) => `
          <div class="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs">
            <div class="min-w-0">
              <div class="font-bold truncate">${r.title || "Live Poll"} <span class="text-slate-400 font-normal">(${r.session_id || ""})</span></div>
              <div class="text-[11px] text-slate-500">Winner: <span class="font-semibold text-emerald-700 dark:text-emerald-400">${r.winner_name || "N/A"}</span> • ${r.total_votes || 0} ${Number(r.total_votes) === 1 ? "vote" : "votes"}</div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              <button type="button" data-votes-poll="${r.id}" class="lp-votes-btn px-2 py-1 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-bold hover:bg-amber-100">Votes</button>
              <a href="./present.html?poll=${r.id}" target="_blank" rel="noopener" class="px-2 py-1 rounded bg-slate-900 text-white text-[10px] font-bold hover:bg-slate-700">View ↗</a>
              <button type="button" data-del-poll="${r.id}" class="lp-del-btn px-2 py-1 rounded bg-red-50 text-red-600 border border-red-200 text-[10px] font-bold hover:bg-red-100">Delete</button>
            </div>
          </div>
        `).join("")}
      </div>`;
    histEl.querySelectorAll(".lp-votes-btn").forEach((btn) => {
      btn.onclick = async () => {
        const pid = btn.dataset.votesPoll;
        const row = btn.closest("div.flex.items-center.justify-between");
        const existing = row?.nextElementSibling?.classList?.contains("lp-votes-drawer") ? row.nextElementSibling : null;
        if (existing) { existing.remove(); return; }
        btn.disabled = true;
        const { data: details } = await sb.rpc("get_live_poll_votes_detail", { p_poll_id: pid });
        btn.disabled = false;
        const drawer = document.createElement("div");
        drawer.className = "lp-votes-drawer px-3 py-2 -mt-1 rounded-b-lg bg-white dark:bg-slate-900 border border-t-0 border-slate-200 dark:border-slate-700 text-[11px] space-y-1";
        const list = Array.isArray(details) ? details : [];
        drawer.innerHTML = list.length
          ? list.map((d) => `<div><span class="font-semibold">${d.voter_name}</span> <span class="text-slate-400">→</span> <span class="font-semibold text-emerald-700 dark:text-emerald-400">${d.nominee_name}</span></div>`).join("")
          : `<div class="text-slate-400">No individual vote records found.</div>`;
        row?.after(drawer);
      };
    });
    histEl.querySelectorAll(".lp-del-btn").forEach((btn) => {
      btn.onclick = async () => {
        const pid = btn.dataset.delPoll;
        if (!pid) return;
        btn.disabled = true;
        btn.textContent = "...";
        await sb.rpc("delete_live_poll", { p_poll_id: pid });
        btn.closest("div.flex.items-center.justify-between")?.remove();
      };
    });
  })();
}