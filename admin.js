export function toLocalDatetimeInputValue(isoStr) {
  const d = new Date(isoStr);
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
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

export async function loadAdminRoster(ctx) {
  const { supabase, dashboardState, escapeHtml, showToast, loadAuthenticatedDashboard, wireModalDismiss, adminShowAll } = ctx;
  const list = document.getElementById("adminRosterList");
  if (!list) return;
  const { data, error } = await supabase.rpc("admin_list_profiles");
  if (error || !data) {
    list.textContent = error?.message || "Unable to load users.";
    return;
  }

  let visibleCount = 25;
  const renderPage = () => {
    const slice = data.slice(0, visibleCount);
    list.innerHTML = `
      <div class="text-[11px] font-bold text-slate-500 mb-2">Registered Users (${data.length})</div>
      <div class="divide-y divide-amber-200/70 dark:divide-slate-800">
        ${slice.map(u => {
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
      ${visibleCount < data.length ? `<div class="pt-3"><button type="button" id="loadMoreRosterBtn" class="text-xs font-bold px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:border-brand-charcoal">Show More (${data.length - visibleCount} remaining)</button></div>` : ""}
    `;

    document.getElementById("loadMoreRosterBtn")?.addEventListener("click", () => {
      visibleCount += 25;
      renderPage();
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

  renderPage();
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

export async function openAdminSuccessWorkModal(ctx) {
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
          <span class="font-extrabold text-sm text-slate-900 dark:text-white">${escapeHtml(item.public_alias)} ${item.email ? `<span class="text-xs font-normal text-slate-500">(${escapeHtml(item.email)})</span>` : ""}</span>
          <span class="text-[11px] text-slate-400">${new Date(item.submitted_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>
        </div>
        <div class="text-[11px] font-bold text-amber-700 dark:text-amber-400">${escapeHtml(item.session_title)}</div>
        ${item.notes_text || item.notes ? `<p class="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-line">${escapeHtml(item.notes_text || item.notes)}</p>` : ""}
        ${fileLinkHtml ? `<div>${fileLinkHtml}</div>` : ""}
      </div>
    `;
  }));

  body.innerHTML = rowsHtml.join("");
}