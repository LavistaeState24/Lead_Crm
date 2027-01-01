const DEMO = !SUPABASE_URL || new URLSearchParams(location.search).has("demo");

const STATUS = {
  new: { l: "New", c: "#2f6fd6" }, wa_sent: { l: "WA Sent", c: "#5b8def" }, wa_engaged: { l: "WA Replied", c: "#1f9e8f" },
  visit_scheduled: { l: "Visit Scheduled", c: "#7a4fd0" }, contacted: { l: "Contacted", c: "#d98a00" },
  interested: { l: "Interested", c: "#b8860b" }, visit_done: { l: "Visit Done", c: "#5d3fa8" }, booked: { l: "Booked 🎉", c: "#1f8a4c" },
  not_interested: { l: "Not Interested", c: "#8a7f76" }, junk: { l: "Junk", c: "#c0392b" }, lost: { l: "Lost", c: "#6b6b6b" }
};
const JUNK_REASONS = ["Wrong number", "Number not exist / invalid", "Did not fill form", "Fake / spam", "Broker / agent", "Outside location", "Budget mismatch (very low)", "Job seeker", "Duplicate"];
const CALL_OUTCOMES = ["Connected - Interested", "Connected - Thinking", "Connected - Not interested", "Busy / Call back", "Not reachable", "Switched off", "Wrong number"];
const CAPI_MAP = { new: "Lead", wa_engaged: "wa_engaged", contacted: "contacted", interested: "qualified_lead", visit_scheduled: "visit_scheduled", visit_done: "site_visit_done", booked: "booking_done", junk: "junk_lead", not_interested: "not_interested" };

const state = { token: null, me: null, clients: [], projects: [], team: [], leads: [], client: "", page: "dashboard", sel: new Set(), f: { status: "", q: "", date: "", tc: "" } };
let clientsDataTable = null;
let leadsDataTable = null;
let followupsDataTables = [];
let visitsDataTable = null;
let teamDataTable = null;
const LEAD_TABLE_COLUMNS = ["Selection", "Lead", "Phone", "Client / Project", "Campaign / Ad", "Status", "Telecaller", "Aayi"];
const leadColumnVisibility = LEAD_TABLE_COLUMNS.map(() => true);

const $ = s => document.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pill = s => `<span class="pill" style="background:${STATUS[s]?.c}1a;color:${STATUS[s]?.c}">${STATUS[s]?.l ?? s}</span>`;
const fmt = d => d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";
const fmtD = d => d ? new Date(d).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" }) : "";
const cName = id => state.clients.find(c => c.id === id)?.name ?? "—";
const pName = id => state.projects.find(p => p.id === id)?.name ?? "—";
const tName = id => state.team.find(t => t.id === id)?.name ?? "—";
function toast(m) { const t = $("#toast"); t.textContent = m; t.classList.remove("hidden"); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add("hidden"), 2600) }

/* ---------------- API ---------------- */
async function api(action, body = {}) {
  if (DEMO) return demoApi(action, body);
  const r = await fetch(`${SUPABASE_URL}/functions/v1/crm-actions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "apikey": SUPABASE_ANON_KEY, "Authorization": "Bearer " + SUPABASE_ANON_KEY, "x-crm-token": state.token || "" },
    body: JSON.stringify({ action, ...body })
  });
  const j = await r.json().catch(() => ({ error: "Server error" }));
  if (r.status === 401 && action !== "login") { logout(); throw new Error("Login expired"); }
  if (j.error) { toast("⚠️ " + j.error); throw new Error(j.error); }
  return j;
}

/* ---------------- AUTH ---------------- */
async function doLogin() {
  $("#loginErr").textContent = "";
  try {
    const j = await api("login", { pin: $("#pin").value });
    state.token = j.token; state.me = j.user;
    try { sessionStorage.setItem("lc_session", JSON.stringify({ token: j.token, user: j.user })) } catch (e) { }
    await boot();
  } catch (e) { $("#loginErr").textContent = e.message }
}
function logout() { try { sessionStorage.removeItem("lc_session") } catch (e) { } location.reload() }
$("#pin").addEventListener("keydown", e => { if (e.key === "Enter") doLogin() });

function isMobileSidebar() { return window.matchMedia("(max-width: 760px)").matches }
function updateSidebarControls() {
  const app = $("#app"), sidebar = $("#sidebar"), toggle = $("#sidebarToggle");
  const mobile = isMobileSidebar();
  const expanded = mobile ? app.classList.contains("sidebar-open") : !app.classList.contains("sidebar-collapsed");
  toggle.setAttribute("aria-expanded", String(expanded));
  toggle.setAttribute("aria-label", mobile ? (expanded ? "Close navigation" : "Open navigation") : (expanded ? "Collapse sidebar" : "Expand sidebar"));
  toggle.querySelector("i").className = `fa-solid ${mobile && expanded ? "fa-xmark" : "fa-bars"}`;
  sidebar.setAttribute("aria-hidden", String(mobile && !expanded));
  sidebar.inert = mobile && !expanded;
}
function toggleSidebar() {
  const app = $("#app");
  if (isMobileSidebar()) app.classList.toggle("sidebar-open");
  else app.classList.toggle("sidebar-collapsed");
  updateSidebarControls();
}
function closeSidebar(returnFocus = true) {
  if (!isMobileSidebar() || !$("#app").classList.contains("sidebar-open")) return;
  $("#app").classList.remove("sidebar-open");
  updateSidebarControls();
  if (returnFocus) $("#sidebarToggle").focus();
}
$("#sidebarToggle").addEventListener("click", toggleSidebar);
$("#sidebarBackdrop").addEventListener("click", () => closeSidebar());
$("#nav").addEventListener("click", event => {
  if (event.target.closest("button")) closeSidebar();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeSidebar();
});
window.addEventListener("resize", () => {
  if (isMobileSidebar()) $("#app").classList.remove("sidebar-collapsed");
  else $("#app").classList.remove("sidebar-open");
  updateSidebarControls();
});
updateSidebarControls();

async function boot() {
  const j = await api("bootstrap");
  Object.assign(state, { clients: j.clients, projects: j.projects || [], team: j.team || [] });
  if (j.me) state.me = { ...state.me, ...j.me };
  $("#login").classList.add("hidden"); $("#app").classList.remove("hidden");
  $("#meName").textContent = state.me.name; $("#meRole").textContent = state.me.role === "admin" ? "Admin" : "Telecaller";
  if (DEMO) $("#demoBadge").classList.remove("hidden");
  $("#clientSel").innerHTML = `<option value="">All Clients</option>` + state.clients.map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join("");
  $("#clientSel").value = state.client;
  const pages = [["dashboard", "fa-gauge-high", "Dashboard"], ["leads", "fa-users", "Leads"], ["followups", "fa-phone-volume", "Follow-ups"], ["visits", "fa-calendar-check", "Site Visits"]];
  if (state.me.role === "admin") pages.push(["clients", "fa-building", "Clients & Projects"], ["team", "fa-user-group", "Team"], ["setup", "fa-book-open", "Setup Guide"]);
  $("#nav").innerHTML = pages.map(([k, icon, label]) => `<button type="button" class="nav-link" data-p="${k}" title="${label}" aria-label="${label}" onclick="go('${k}')"><i class="fa-solid ${icon}" aria-hidden="true"></i><span>${label}</span></button>`).join("");
  go(state.page);
}
function go(p) { state.page = p; state.sel.clear(); document.querySelectorAll("#nav button").forEach(b => { const active = b.dataset.p === p; b.classList.toggle("active", active); if (active) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }); refresh(); }

async function refresh() {
  destroyClientsDataTable();
  destroyLeadsDataTable();
  destroyFollowupsDataTables();
  destroyVisitsDataTable();
  destroyTeamDataTable();
  const titles = { dashboard: "Dashboard", leads: "Leads", followups: "Aaj ke Follow-ups", visits: "Site Visits", clients: "Clients & Projects", team: "Team", setup: "Setup Guide" };
  $("#pageTitle").textContent = titles[state.page];
  $("#view").innerHTML = `<div class="empty">Loading…</div>`;
  if (["dashboard", "leads", "followups"].includes(state.page)) {
    const j = await api("leads", { client_id: state.client || undefined }); state.leads = j.leads || [];
  }
  ({ dashboard: renderDash, leads: renderLeads, followups: renderFollow, visits: renderVisits, clients: renderClients, team: renderTeam, setup: renderSetup })[state.page]();
}

/* ---------------- DASHBOARD ---------------- */
function renderDash() {
  const L = state.leads, n = L.length || 1;
  const today = new Date().toDateString();
  const cnt = s => L.filter(l => l.status === s).length;
  const reached = s => L.filter(l => s.includes(l.status)).length;
  const todayN = L.filter(l => new Date(l.created_at).toDateString() === today).length;
  const engaged = reached(["wa_engaged", "visit_scheduled", "contacted", "interested", "visit_done", "booked"]);
  const visits = reached(["visit_scheduled", "visit_done", "booked"]);
  const junk = cnt("junk");
  const hot = L.filter(l => l.next_followup && new Date(l.next_followup) <= new Date() && !["junk", "not_interested", "booked", "lost"].includes(l.status)).length;
  const kpi = (l, v, s = "") => `<div class="kpi"><div class="l">${l}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;
  const clients = state.clients.filter(c => !state.client || c.id === state.client).map(c => {
    const leads = L.filter(l => l.client_id === c.id);
    const visitCount = leads.filter(l => ["visit_scheduled", "visit_done", "booked"].includes(l.status)).length;
    const bookedCount = leads.filter(l => l.status === "booked").length;
    const junkCount = leads.filter(l => l.status === "junk").length;
    const junkPercent = leads.length ? Math.round(junkCount / leads.length * 100) : 0;
    const visitPercent = leads.length ? Math.round(visitCount / leads.length * 100) : 0;
    const bookedPercent = leads.length ? Math.round(bookedCount / leads.length * 100) : 0;
    const todayCount = leads.filter(l => new Date(l.created_at).toDateString() === today).length;
    const junkColor = junkPercent > 30 ? "var(--red)" : junkPercent > 15 ? "var(--amber)" : "var(--green)";
    return `<tr>
      <td><div class="dashboard-client-name"><span class="dashboard-client-icon"><i class="fa-solid fa-building" aria-hidden="true"></i></span><b>${esc(c.name)}</b></div></td>
      <td><b>${leads.length}</b><span class="dashboard-cell-caption">leads</span></td>
      <td><b>${todayCount}</b><span class="dashboard-cell-caption">today</span></td>
      <td><b>${visitCount}</b><span class="dashboard-cell-caption">${visitPercent}% of leads</span></td>
      <td><b>${bookedCount}</b><span class="dashboard-cell-caption">${bookedPercent}% conversion</span></td>
      <td><div class="dashboard-junk-metric"><div class="dashboard-junk-track"><i style="width:${junkPercent}%;background:${junkColor}"></i></div><b>${junkPercent}%</b></div><span class="dashboard-cell-caption">${junkCount} junk</span></td>
    </tr>`;
  });
  const order = ["new", "wa_sent", "wa_engaged", "contacted", "interested", "visit_scheduled", "visit_done", "booked", "not_interested", "junk"];
  const funnel = order.map(status => {
    const count = cnt(status);
    const percent = L.length ? Math.round(count / L.length * 100) : 0;
    return `<div class="dashboard-funnel-item">
      <div class="dashboard-funnel-label">${pill(status)}<span class="dashboard-funnel-share">${percent}%</span></div>
      <div class="dashboard-funnel-track" role="progressbar" aria-label="${esc(STATUS[status].l)} share of leads" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent}"><i style="width:${percent}%;background:${STATUS[status].c}"></i></div>
      <b class="dashboard-funnel-count">${count}<span>leads</span></b>
    </div>`;
  }).join("");
  $("#view").innerHTML = `
  <div class="kpis">
    ${kpi("Total Leads", L.length, `${todayN} aaj aayi`)}
    ${kpi("WhatsApp Engaged", engaged, `${Math.round(engaged / n * 100)}% ne reply kiya`)}
    ${kpi("Site Visits", visits, `${cnt("visit_done")} visit done`)}
    ${kpi("Bookings", cnt("booked"), `${(cnt("booked") / n * 100).toFixed(1)}% conversion`)}
    ${kpi("Junk Ratio", Math.round(junk / n * 100) + "%", `${junk} junk leads → Meta ko bheje`)}
    ${kpi("🔥 Pending Calls", hot, "follow-up due / call-back")}
  </div>
  <div class="dashboard-insights">
    <section class="card dashboard-panel" aria-labelledby="clientPerformanceTitle">
      <div class="dashboard-panel-heading">
        <div><h2 id="clientPerformanceTitle">Client-wise Performance</h2><p>Lead activity and outcomes by client</p></div>
        <span class="dashboard-panel-total">${clients.length} ${clients.length === 1 ? "client" : "clients"}</span>
      </div>
      <div class="dashboard-table-wrap"><table class="dashboard-client-table">
        <thead><tr><th>Client</th><th>Leads</th><th>Today</th><th>Visits</th><th>Booked</th><th>Junk</th></tr></thead>
        <tbody>${clients.length ? clients.join("") : `<tr><td colspan="6" class="empty">No clients to show</td></tr>`}</tbody>
      </table></div>
      <p class="dashboard-panel-note">Visit total includes scheduled visits, completed visits, and bookings.</p>
    </section>
    <section class="card dashboard-panel dashboard-funnel-panel" aria-labelledby="leadFunnelTitle">
      <div class="dashboard-panel-heading">
        <div><h2 id="leadFunnelTitle">Lead Funnel</h2><p>Current status across all leads</p></div>
        <span class="dashboard-panel-total">${L.length} total</span>
      </div>
      <div class="dashboard-funnel-list">${funnel}</div>
      <p class="dashboard-panel-note">Each bar shows that status as a share of all leads. Statuses show the latest stage, not cumulative progress.</p>
    </section>
  </div>
  <div class="card"><h3>Junk Reasons (Meta ko feedback)</h3>
    ${(() => {
      const m = {}; L.filter(l => l.status === "junk").forEach(l => m[l.junk_reason || "Other"] = (m[l.junk_reason || "Other"] || 0) + 1);
      const e = Object.entries(m).sort((a, b) => b[1] - a[1]); const mx = Math.max(1, ...e.map(x => x[1]));
      return e.length ? e.map(([k, v]) => `<div class="funnel-row"><span class="small">${esc(k)}</span><div class="bar"><i style="width:${v / mx * 100}%;background:var(--red)"></i></div><b>${v}</b></div>`).join("") : `<div class="mute">Abhi koi junk mark nahi hua</div>`
    })()}
  </div>`;
}

/* ---------------- LEADS ---------------- */
function filtered() {
  const f = state.f;
  return state.leads.filter(l => (!f.status || l.status === f.status)
    && (!f.tc || (f.tc === "none" ? !l.assigned_to : l.assigned_to === f.tc))
    && (!f.date || new Date(l.created_at) >= cutoff(f.date)));
}
function cutoff(k) { if (k === "today") { const d = new Date(); d.setHours(0, 0, 0, 0); return d } return new Date(Date.now() - ({ "7d": 7, "30d": 30 }[k]) * 864e5) }
function renderLeads() {
  const isA = state.me.role === "admin";
  $("#view").innerHTML = `
  <div class="filters">
    <select class="in" onchange="state.f.status=this.value;drawTable()"><option value="">All Status</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${state.f.status === k ? "selected" : ""}>${v.l}</option>`).join("")}</select>
    <select class="in" onchange="state.f.date=this.value;drawTable()"><option value="" ${state.f.date === "" ? "selected" : ""}>All time</option><option value="today" ${state.f.date === "today" ? "selected" : ""}>Today</option><option value="7d" ${state.f.date === "7d" ? "selected" : ""}>Last 7 days</option><option value="30d" ${state.f.date === "30d" ? "selected" : ""}>Last 30 days</option></select>
    ${isA ? `<select class="in" onchange="state.f.tc=this.value;drawTable()"><option value="" ${state.f.tc === "" ? "selected" : ""}>All Telecallers</option><option value="none" ${state.f.tc === "none" ? "selected" : ""}>Unassigned</option>${state.team.filter(t => t.role === "telecaller").map(t => `<option value="${t.id}" ${state.f.tc === t.id ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>` : ""}
    <span style="flex:1"></span>
    <details class="leads-column-picker">
      <summary class="btn ghost sm">Columns</summary>
      <div class="leads-column-options">${LEAD_TABLE_COLUMNS.map((column, index) => index === 0 ? "" : `<label><input type="checkbox" ${leadColumnVisibility[index] ? "checked" : ""} onchange="setLeadColumnVisible(${index},this.checked)"> ${column}</label>`).join("")}</div>
    </details>
    <button class="btn ghost sm" onclick="exportCSV()"> Excel/CSV</button>
    <button class="btn gold sm" onclick="addLeadModal()">Add Lead</button>
  </div>
  <div id="bulk"></div>
  <section class="card leads-table-card" aria-label="Leads table"><table id="ltable" class="leads-table"></table></section>`;
  drawTable();
}
function drawTable() {
  const rows = filtered();
  const previous = leadsDataTable ? { page: leadsDataTable.page(), length: leadsDataTable.page.len(), search: leadsDataTable.search() } : null;
  destroyLeadsDataTable();
  renderBulkActions();
  const now = new Date();
  const body = rows.slice(0, 500).map(l => `<tr class="click" data-lead-id="${esc(l.id)}" onclick="openLead('${l.id}')">
     <td onclick="event.stopPropagation()"><input type="checkbox" aria-label="Select lead ${esc(l.name || l.phone || "")}" ${state.sel.has(l.id) ? "checked" : ""} onchange="selectLead('${l.id}',this.checked)"></td>
     <td><b>${esc(l.name || "—")}</b>${l.next_followup && new Date(l.next_followup) <= now && !["junk", "not_interested", "booked", "lost"].includes(l.status) ? ` <span class="hot">● CALL</span>` : ""}<div class="mute small">${esc(l.city || "")} ${l.budget ? "· " + esc(l.budget) : ""}</div></td>
     <td>${esc(l.phone || "")}</td>
     <td>${esc(cName(l.client_id))}<div class="mute small">${esc(pName(l.project_id))}</div></td>
     <td class="small">${esc(l.campaign_name || l.source)}<div class="mute">${esc(l.ad_name || "")}</div></td>
     <td>${pill(l.status)}</td><td class="small">${l.assigned_to ? esc(tName(l.assigned_to)) : '<span class="mute">—</span>'}</td>
     <td class="small mute" data-order="${l.created_at ? new Date(l.created_at).getTime() : 0}">${fmt(l.created_at)}</td></tr>`).join("");
  $("#ltable").innerHTML = `<thead><tr><th><input type="checkbox" aria-label="Select all matching leads" onchange="rowsAll(this.checked)"></th>${LEAD_TABLE_COLUMNS.slice(1).map(column => `<th>${column}</th>`).join("")}</tr></thead><tbody>${body}</tbody>`;
  leadsDataTable = new DataTable("#ltable", {
    autoWidth: false,
    pageLength: previous ? previous.length : 10,
    lengthMenu: [[5, 10, 25, 50, 100], [5, 10, 25, 50, 100]],
    order: [],
    pagingType: "simple_numbers",
    search: { search: previous ? previous.search : state.f.q },
    columnDefs: [{ targets: 0, orderable: false, searchable: false }],
    layout: { topStart: "pageLength", topEnd: "search", bottomStart: "info", bottomEnd: "paging" },
    language: {
      search: "Search leads:",
      searchPlaceholder: "Name, phone, campaign...",
      lengthMenu: "Show _MENU_ leads",
      info: "Showing _START_ to _END_ of _TOTAL_ leads",
      infoEmpty: "No leads to show",
      infoFiltered: "(filtered from _MAX_ total leads)",
      zeroRecords: "No leads match your search",
      emptyTable: "Koi lead nahi"
    }
  });
  leadsDataTable.columns().every(function (index) {
    if (index > 0) this.visible(leadColumnVisibility[index]);
  });
  const table = leadsDataTable;
  table.on("search.dt", () => { if (leadsDataTable === table) state.f.q = table.search(); });
  table.on("draw.dt", updateLeadTableSelection);
  if (previous) {
    const lastPage = Math.max(0, leadsDataTable.page.info().pages - 1);
    leadsDataTable.page(Math.min(previous.page, lastPage)).draw("page");
  }
  updateLeadTableSelection();
}
function renderBulkActions() {
  $("#bulk").innerHTML = state.sel.size ? `<div class="bulk"><b>${state.sel.size} selected</b>
     <select class="in" id="bulkReason" style="width:auto">${JUNK_REASONS.map(r => `<option>${r}</option>`).join("")}</select>
     <button class="btn red sm" onclick="bulk('junk')">Mark Junk → Meta</button>
     <button class="btn ghost sm" onclick="bulk('not_interested')">Not Interested</button>
     <button class="btn ghost sm" onclick="clearLeadSelection()">Clear</button>${state.me.role === "admin" ? `<button class="btn red sm" onclick="bulkDelete()">🗑 Delete</button>` : ""}</div>` : "";
}
function destroyLeadsDataTable() {
  if (!leadsDataTable) return;
  const table = leadsDataTable;
  leadsDataTable = null;
  table.off("search.dt");
  table.off("draw.dt");
  table.destroy();
}
function setLeadColumnVisible(index, visible) {
  leadColumnVisibility[index] = visible;
  if (leadsDataTable) leadsDataTable.column(index).visible(visible);
}
function updateLeadTableSelection() {
  if (!leadsDataTable) return;
  const allRows = leadsDataTable.rows().nodes().toArray();
  allRows.forEach(row => {
    const checkbox = row.querySelector("input[type=checkbox]");
    if (checkbox) checkbox.checked = state.sel.has(row.dataset.leadId);
  });
  const matchingRows = leadsDataTable.rows({ search: "applied" }).nodes().toArray();
  const selectedCount = matchingRows.filter(row => state.sel.has(row.dataset.leadId)).length;
  const selectAll = $("#ltable thead input[type=checkbox]");
  if (selectAll) {
    selectAll.checked = matchingRows.length > 0 && selectedCount === matchingRows.length;
    selectAll.indeterminate = selectedCount > 0 && selectedCount < matchingRows.length;
  }
}
function selectLead(id, selected) {
  if (selected) state.sel.add(id);
  else state.sel.delete(id);
  renderBulkActions();
  updateLeadTableSelection();
}
function clearLeadSelection() {
  state.sel.clear();
  renderBulkActions();
  updateLeadTableSelection();
}
// ---------------- LEAD ACTIONS ---------------- to delete a lead, we need to delete its calls, WhatsApp messages and visits too. So we ask for confirmation.

async function delLead(id) {
  if (!confirm("Ye lead pakka delete karni hai? Uski calls, WhatsApp chat aur visits bhi delete ho jayengi. Wapas nahi aayegi.")) return;
  await api("delete", { what: "lead", id }); closeDrawer(); toast("Lead delete ho gayi"); refresh();
}
async function bulkDelete() {
  if (!confirm(`${state.sel.size} Are you sure you want to delete these leads? They will be permanently removed.`)) return;
  for (const id of state.sel) await api("delete", { what: "lead", id });
  toast(`${state.sel.size} lead deleted successfully`); state.sel.clear(); refresh();
}

function getMatchingTableLeads() {
  if (!leadsDataTable) return filtered().slice(0, 500);
  return leadsDataTable.rows({ search: "applied" }).nodes().toArray()
    .map(row => state.leads.find(l => l.id === row.dataset.leadId))
    .filter(Boolean);
}
function rowsAll(v) {
  getMatchingTableLeads().forEach(l => v ? state.sel.add(l.id) : state.sel.delete(l.id));
  renderBulkActions();
  updateLeadTableSelection();
}
async function bulk(status) {
  const r = await api("bulk_status", { ids: [...state.sel], status, junk_reason: $("#bulkReason")?.value });
  toast(`${r.updated} leads updated · Meta ko feedback gaya`); state.sel.clear(); refresh();
}
function exportCSV() {
  const cols = ["name", "phone", "email", "city", "budget", "status", "junk_reason", "campaign_name", "ad_name", "created_at"];
  const rows = getMatchingTableLeads().map(l => [...cols.map(c => l[c] ?? ""), cName(l.client_id), pName(l.project_id), tName(l.assigned_to)]);
  const csv = [[...cols, "client", "project", "telecaller"], ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" })); a.download = "leads.csv"; a.click();
}

/* ---------------- FOLLOW-UPS ---------------- */
function renderFollow() {
  const now = new Date(), end = new Date(); end.setHours(23, 59, 59);
  const open = l => !["junk", "not_interested", "booked", "lost"].includes(l.status);
  const due = state.leads.filter(l => open(l) && l.next_followup && new Date(l.next_followup) <= end).sort((a, b) => new Date(a.next_followup) - new Date(b.next_followup));
  const fresh = state.leads.filter(l => ["new", "wa_sent", "wa_engaged"].includes(l.status)).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const overdue = due.filter(l => new Date(l.next_followup) < now).length;
  const rows = leads => leads.map(l => {
    const followup = l.next_followup ? new Date(l.next_followup) : new Date(l.created_at);
    const overdueClass = l.next_followup && followup < now ? "is-overdue" : "";
    return `<tr class="click" data-lead-id="${esc(l.id)}">
      <td><div class="followup-lead-name"><b>${esc(l.name || "—")}</b><span>${esc(cName(l.client_id))} · ${esc(pName(l.project_id))}</span></div></td>
      <td>${esc(l.phone || "—")}</td>
      <td>${pill(l.status)}</td>
      <td class="${overdueClass}" data-order="${followup.getTime()}">${fmt(followup)}</td>
      <td><a class="btn sm green" href="tel:+${esc(l.phone || "")}" aria-label="Call ${esc(l.name || l.phone || "lead")}"><i class="fa-solid fa-phone" aria-hidden="true"></i><span>Call</span></a></td>
    </tr>`;
  }).join("");
  $("#view").innerHTML = `
    <section class="followups-page">
      <div class="kpis followups-summary">
        <div class="kpi"><div class="l">Follow-ups due today</div><div class="v">${due.length}</div><div class="s">Scheduled for today or earlier</div></div>
        <div class="kpi"><div class="l">Overdue</div><div class="v">${overdue}</div><div class="s">Needs attention</div></div>
        <div class="kpi"><div class="l">Fresh leads</div><div class="v">${fresh.length}</div><div class="s">New, WhatsApp sent or replied</div></div>
      </div>
      <section class="card ops-table-card followups-panel" aria-labelledby="dueFollowupsTitle">
        <div class="page-section-heading"><div><h2 id="dueFollowupsTitle">Due follow-ups</h2><p>Leads with a follow-up scheduled by the end of today</p></div><span class="page-count-badge is-amber">${due.length} due</span></div>
        <div class="page-table-wrap"><table id="dueFollowupsTable" class="page-data-table followups-table">
          <thead><tr><th>Lead / Client</th><th>Phone</th><th>Status</th><th>Follow-up time</th><th>Action</th></tr></thead>
          <tbody>${rows(due)}</tbody>
        </table></div>
      </section>
      <section class="card ops-table-card followups-panel" aria-labelledby="freshLeadsTitle">
        <div class="page-section-heading"><div><h2 id="freshLeadsTitle">Fresh leads to contact</h2><p>New and WhatsApp leads that may need a first call</p></div><span class="page-count-badge is-blue">${fresh.length} fresh</span></div>
        <div class="page-table-wrap"><table id="freshLeadsTable" class="page-data-table followups-table">
          <thead><tr><th>Lead / Client</th><th>Phone</th><th>Status</th><th>Received</th><th>Action</th></tr></thead>
          <tbody>${rows(fresh)}</tbody>
        </table></div>
      </section>
    </section>`;
  initFollowupsDataTable("#dueFollowupsTable", [[3, "asc"]], "follow-up");
  initFollowupsDataTable("#freshLeadsTable", [[3, "desc"]], "fresh lead");
}

function initFollowupsDataTable(selector, order, label) {
  const table = new DataTable(selector, {
    autoWidth: false,
    pageLength: 10,
    lengthMenu: [[5, 10, 25, 50], [5, 10, 25, 50]],
    order,
    pagingType: "simple_numbers",
    columnDefs: [{ targets: 4, orderable: false, searchable: false }],
    language: {
      search: "Search:",
      searchPlaceholder: `Search ${label}...`,
      lengthMenu: "Show _MENU_",
      info: "Showing _START_ to _END_ of _TOTAL_",
      infoEmpty: "No entries to show",
      infoFiltered: "(filtered from _MAX_ total)",
      zeroRecords: "No matching leads",
      emptyTable: "Nothing to show here"
    }
  });
  followupsDataTables.push(table);
  table.table().node().addEventListener("click", event => {
    if (event.target.closest("a, button, input, select")) return;
    const row = event.target.closest("tr[data-lead-id]");
    if (row) openLead(row.dataset.leadId);
  });
}
function destroyFollowupsDataTables() {
  followupsDataTables.forEach(table => table.destroy());
  followupsDataTables = [];
}

/* ---------------- LEAD DRAWER ---------------- */
async function openLead(id) {
  const d = await api("lead_detail", { id }); const l = d.lead;
  const isA = state.me.role === "admin";
  const projOpts = state.projects.filter(p => p.client_id === l.client_id).map(p => `<option value="${p.id}" ${p.id === l.project_id ? "selected" : ""}>${esc(p.name)}</option>`).join("");
  $("#drawer").innerHTML = `
  <div class="dh">
    <div style="flex:1"><div style="font-size:18px;font-weight:700">${esc(l.name || "Unknown")} ${pill(l.status)}</div>
      <div class="mute small">${esc(cName(l.client_id))} · ${l.source === "meta" ? "Meta Lead Ad" : esc(l.source)} · ${fmt(l.created_at)}</div></div>
    <a class="btn green" href="tel:+${esc(l.phone)}"> Call</a>
    <a class="btn ghost" target="_blank" href="https://wa.me/${esc(l.phone)}">WA</a>
    ${isA ? `<button class="btn red sm" onclick="delLead('${l.id}')"> Delete</button>` : ""}
    <button class="btn ghost" onclick="closeDrawer()">✕</button>
  </div>
  <div class="db">
    <div>
      <div class="kv">
        <span>Phone</span><b>${esc(l.phone || "")}</b><span>Email</span><span>${esc(l.email || "—")}</span>
        <span>City</span><span>${esc(l.city || "—")}</span><span>Budget</span><span>${esc(l.budget || "—")}</span>
        <span>Campaign</span><span class="small">${esc(l.campaign_name || "—")}<br><span class="mute">${esc(l.ad_name || "")}</span></span>
        <span>Project</span><span><select class="in" onchange="upd('${l.id}',{project_id:this.value})">${projOpts}</select></span>
        <span>Telecaller</span><span>${isA ? `<select class="in" onchange="upd('${l.id}',{assigned_to:this.value})"><option value="">Unassigned</option>${state.team.filter(t => t.active !== false).map(t => `<option value="${t.id}" ${t.id === l.assigned_to ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>` : esc(tName(l.assigned_to))}</span>
      </div>
      ${Object.keys(l.extra || {}).length ? `<details class="small"><summary class="mute">Form ke saare answers</summary><div class="kv" style="margin-top:6px">${Object.entries(l.extra).filter(([k, v]) => v).map(([k, v]) => `<span>${esc(k)}</span><span>${esc(v)}</span>`).join("")}</div></details>` : ""}

      <div class="sec">Status update (Meta ko auto jaata hai)</div>
      <div class="status-btns">${["contacted", "interested", "visit_done", "booked", "not_interested", "lost"].map(s => `<button class="${l.status === s ? "on" : ""}" onclick="setSt('${l.id}','${s}')">${STATUS[s].l}</button>`).join("")}
        <button style="border-color:var(--red);color:var(--red)" onclick="junkModal('${l.id}')">🚫 Junk</button></div>
      ${l.status === "junk" ? `<div class="small" style="color:var(--red)">Junk reason: ${esc(l.junk_reason)}</div>` : ""}

      <div class="sec">Call log</div>
      <div class="row"><select class="in" id="callOut">${CALL_OUTCOMES.map(o => `<option>${o}</option>`).join("")}</select></div>
      <div class="row" style="margin-top:6px"><input class="in" id="callNote" placeholder="Note (optional)"></div>
      <div class="small mute" style="margin-top:6px">Next follow-up</div><div class="row"><input class="in" type="datetime-local" id="callNext"><button class="btn sm" onclick="logCall('${l.id}')">Save</button></div>

      <div class="sec">Site Visit</div>
      ${(d.visits || []).map(v => `<div class="small" style="margin-bottom:4px">📅 <b>${fmtD(v.visit_date)} ${esc(v.visit_time || "")}</b> — ${esc(v.status)} <span class="mute">(${esc(v.booked_via)})</span></div>`).join("") || `<div class="mute small">Abhi koi visit nahi</div>`}
      <div class="row" style="margin-top:6px"><input class="in" type="date" id="vDate"><input class="in" id="vTime" placeholder="11:00 AM"><button class="btn sm" onclick="addVisit('${l.id}')">Fix</button></div>
      <label class="small"><input type="checkbox" id="vNotify" checked> Client ko WhatsApp confirmation bhejo</label>

      <div class="sec">Notes</div>
      <textarea class="in" rows="2" id="noteTxt" placeholder="Kuch bhi likho..."></textarea>
      <button class="btn sm" style="margin-top:6px" onclick="addNote('${l.id}')">Add note</button>
    </div>
    <div>
      <div class="sec" style="margin-top:0">WhatsApp chat</div>
      <div class="chat" id="chat">${(d.messages || []).map(m => `<div class="msg ${m.direction}">${esc(m.body)}<div class="t">${fmt(m.created_at)} ${m.direction === "out" ? "· " + esc(m.status || "") : ""}</div></div>`).join("") || `<div class="mute small" style="margin:auto">Abhi koi message nahi</div>`}</div>
      <div class="row" style="margin-top:8px"><input class="in" id="waTxt" placeholder="Message likho..." onkeydown="if(event.key==='Enter')sendWa('${l.id}','text')"><button class="btn green sm" onclick="sendWa('${l.id}','text')">Send</button></div>
      <div class="row" style="margin-top:6px;flex-wrap:wrap"><button class="btn ghost sm" onclick="sendWa('${l.id}','brochure')">📄 Brochure</button><button class="btn ghost sm" onclick="sendWa('${l.id}','template')">↻ Welcome template</button></div>
      <div class="mute small" style="margin-top:4px">Normal message sirf tab jaata hai jab client ne 24 ghante me reply kiya ho. Warna template bhejo.</div>

      <div class="sec">Activity</div>
      <div class="tl">${(d.activities || []).map(a => `<div><b>${esc(a.by_name)}</b> · <span class="mute">${fmt(a.created_at)}</span><br>${esc(a.text)}</div>`).join("")}</div>

      <div class="sec">Meta CAPI log</div>
      ${(d.capi || []).map(c => `<div class="small">${c.ok ? "✅" : "⚠️"} <b>${esc(c.event_name)}</b> <span class="mute">${fmt(c.created_at)}</span>${c.ok ? "" : `<div class="mute">${esc(c.response)}</div>`}</div>`).join("") || `<div class="mute small">—</div>`}
    </div>
  </div>`;
  $("#drawer").classList.add("open"); $("#shade").classList.remove("hidden");
  const ch = $("#chat"); ch.scrollTop = ch.scrollHeight;
}
function closeDrawer() { $("#drawer").classList.remove("open"); $("#shade").classList.add("hidden") }
async function upd(id, patch) { await api("update_lead", { id, ...patch }); toast("Saved"); const l = state.leads.find(x => x.id === id); if (l) Object.assign(l, patch); }
async function setSt(id, status) {
  await api("update_lead", { id, status }); toast(`Status: ${STATUS[status].l} · Meta event: ${CAPI_MAP[status] || "—"}`);
  const l = state.leads.find(x => x.id === id); if (l) l.status = status; openLead(id); if (state.page !== "visits") drawTableSafe();
}
function drawTableSafe() { if (state.page === "leads") drawTable(); else if (state.page === "dashboard") renderDash(); else if (state.page === "followups") renderFollow(); }
function junkModal(id) {
  modal(`<h3 style="margin-top:0">🚫 Junk mark karo</h3><p class="mute small">Ye reason Meta ko "junk_lead" event ke saath jaayega — Meta aise logon ko ads dikhana kam karega.</p>
   <select class="in" id="jr">${JUNK_REASONS.map(r => `<option>${r}</option>`).join("")}</select>
   <div class="row" style="margin-top:14px;justify-content:flex-end"><button class="btn ghost" onclick="closeModal()">Cancel</button>
   <button class="btn red" onclick="(async()=>{await api('update_lead',{id:'${id}',status:'junk',junk_reason:$('#jr').value});closeModal();toast('Junk → Meta ko bheja');const l=state.leads.find(x=>x.id==='${id}');if(l){l.status='junk';l.junk_reason=$('#jr')?.value}openLead('${id}');drawTableSafe()})()">Mark Junk</button></div>`);
}
async function logCall(id) {
  const nx = $("#callNext").value;
  await api("log_call", { id, outcome: $("#callOut").value, note: $("#callNote").value, next_followup: nx ? new Date(nx).toISOString() : null });
  if ($("#callOut").value === "Wrong number") { junkModal(id); return; }
  toast("Call log saved"); openLead(id);
}
async function addNote(id) { const t = $("#noteTxt").value.trim(); if (!t) return; await api("add_note", { id, text: t }); openLead(id) }
async function addVisit(id) {
  if (!$("#vDate").value) return toast("Date select karo");
  await api("add_visit", { lead_id: id, visit_date: $("#vDate").value, visit_time: $("#vTime").value || "11:00 AM", notify: $("#vNotify").checked });
  toast("Visit fix ho gayi"); const l = state.leads.find(x => x.id === id); if (l) l.status = "visit_scheduled"; openLead(id);
}
async function sendWa(id, kind) {
  const text = $("#waTxt")?.value; if (kind === "text" && !text) return;
  const r = await api("send_wa", { id, kind, text }); toast(r.ok ? "WhatsApp bheja ✅" : "⚠️ " + r.error); openLead(id);
}

/* ---------------- ADD LEAD ---------------- */
function addLeadModal() {
  const cid = state.client || state.clients[0]?.id;
  modal(`<h3 style="margin-top:0">+ Nayi Lead</h3><div class="form-grid">
   <div><label>Client</label><select class="in" id="nl_c" onchange="$('#nl_p').innerHTML=projOpts(this.value)">${state.clients.map(c => `<option value="${c.id}" ${c.id === cid ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
   <div><label>Project</label><select class="in" id="nl_p">${projOpts(cid)}</select></div>
   <div><label>Name</label><input class="in" id="nl_n"></div><div><label>Phone</label><input class="in" id="nl_ph"></div>
   <div><label>City</label><input class="in" id="nl_city"></div><div><label>Source</label><select class="in" id="nl_s"><option>manual</option><option>walk-in</option><option>reference</option><option>99acres</option><option>magicbricks</option><option>housing</option><option>google</option></select></div>
   <div class="full"><label>Notes</label><textarea class="in" id="nl_notes"></textarea></div></div>
   <div class="row" style="margin-top:14px;justify-content:flex-end"><button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn gold" onclick="saveNewLead()">Save</button></div>`);
}
const projOpts = cid => state.projects.filter(p => p.client_id === cid).map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join("");
async function saveNewLead() {
  if (!$("#nl_ph").value) return toast("Phone daalo");
  await api("add_lead", { client_id: $("#nl_c").value, project_id: $("#nl_p").value, name: $("#nl_n").value, phone: $("#nl_ph").value, city: $("#nl_city").value, source: $("#nl_s").value, notes: $("#nl_notes").value });
  closeModal(); toast("Lead add ho gayi"); refresh();
}

/* ---------------- VISITS ---------------- */
async function renderVisits() {
  destroyVisitsDataTable();
  const from = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), to = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const j = await api("visits", { from, to, client_id: state.client || undefined });
  const todayISO = new Date().toISOString().slice(0, 10);
  const vs = j.visits || [];
  const todayVisits = vs.filter(v => v.status === "scheduled" && v.visit_date === todayISO).length;
  const upcoming = vs.filter(v => v.status === "scheduled" && v.visit_date >= todayISO).length;
  const rows = vs.map(v => {
    const visitStatus = String(v.status || "").toLowerCase().replace(/[^a-z0-9_-]/g, "");
    const visitStatusLabel = v.status === "no_show" ? "No-show" : v.status || "—";
    return `<tr data-visit-id="${esc(v.id)}" data-lead-id="${esc(v.lead_id)}">
      <td data-order="${esc(v.visit_date || "")}">${esc(fmtD(v.visit_date))}${v.visit_date === todayISO ? `<span class="visit-today-tag">Today</span>` : ""}</td>
      <td>${esc(v.visit_time || "—")}</td>
      <td><div class="visit-lead-name"><b>${esc(v.lc_leads?.name || "—")}</b><span>${esc(v.lc_leads?.phone || "")}</span></div></td>
      <td><div class="visit-project-name"><b>${esc(pName(v.project_id))}</b><span>${esc(cName(v.client_id))}</span></div></td>
      <td>${esc(tName(v.lc_leads?.assigned_to))}</td>
      <td><span class="visit-status is-${visitStatus}">${esc(visitStatusLabel)}</span></td>
      <td>${v.status === "scheduled" ? `<div class="visit-row-actions">
        <button type="button" class="btn sm green" data-visit-action="done" data-visit-id="${esc(v.id)}"><i class="fa-solid fa-check" aria-hidden="true"></i><span>Done</span></button>
        <button type="button" class="btn sm ghost" data-visit-action="no_show" data-visit-id="${esc(v.id)}">No-show</button>
      </div>` : `<span class="visit-action-complete"><i class="fa-solid fa-check" aria-hidden="true"></i> Updated</span>`}</td>
    </tr>`;
  }).join("");
  $("#view").innerHTML = `<section class="visits-page">
    <div class="kpis visits-summary">
      <div class="kpi"><div class="l">Today</div><div class="v">${todayVisits}</div><div class="s">Scheduled for today</div></div>
      <div class="kpi"><div class="l">Upcoming</div><div class="v">${upcoming}</div><div class="s">Scheduled through the next 30 days</div></div>
      <div class="kpi"><div class="l">Booked on WhatsApp</div><div class="v">${vs.filter(v => v.booked_via === "whatsapp").length}</div><div class="s">Visits sourced from WhatsApp</div></div>
      <div class="kpi"><div class="l">Completed</div><div class="v">${vs.filter(v => v.status === "done").length}</div><div class="s">Visit marked done</div></div>
    </div>
    <section class="card ops-table-card visits-panel" aria-labelledby="visitsTableTitle">
      <div class="page-section-heading"><div><h2 id="visitsTableTitle">Site visit schedule</h2><p>Appointments from the last 3 days through the next 30 days</p></div><span class="page-count-badge">${vs.length} visits</span></div>
      <div class="page-table-wrap"><table id="visitsTable" class="page-data-table visits-table">
        <thead><tr><th>Date</th><th>Time</th><th>Lead</th><th>Project / Client</th><th>Telecaller</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </section>
  </section>`;
  visitsDataTable = new DataTable("#visitsTable", {
    autoWidth: false,
    pageLength: 10,
    lengthMenu: [[5, 10, 25, 50], [5, 10, 25, 50]],
    order: [[0, "asc"]],
    pagingType: "simple_numbers",
    columnDefs: [{ targets: 6, orderable: false, searchable: false }],
    language: {
      search: "Search visits:",
      searchPlaceholder: "Lead, project, telecaller...",
      lengthMenu: "Show _MENU_",
      info: "Showing _START_ to _END_ of _TOTAL_ visits",
      infoEmpty: "No visits to show",
      infoFiltered: "(filtered from _MAX_ total visits)",
      zeroRecords: "No visits match your search",
      emptyTable: "No site visits in this date range"
    }
  });
  $("#visitsTable").addEventListener("click", event => {
    const action = event.target.closest("[data-visit-action]");
    if (action) {
      visitSt(action.dataset.visitId, action.dataset.visitAction);
      return;
    }
    if (event.target.closest("a, button, input, select")) return;
    const row = event.target.closest("tr[data-lead-id]");
    if (row) openLead(row.dataset.leadId);
  });
}
function destroyVisitsDataTable() {
  if (visitsDataTable) { visitsDataTable.destroy(); visitsDataTable = null; }
}
async function visitSt(id, status) { await api("update_visit", { id, status }); toast(status === "done" ? "Visit done → Meta ko 'site_visit_done'" : "Updated"); renderVisits() }

/* ---------------- CLIENTS & PROJECTS ---------------- */
function renderClients() {
  destroyClientsDataTable();
  const activeCount = state.clients.filter(c => c.active !== false).length;
  const setupComplete = c => Boolean(
    c.fb_page_id && c.fb_page_token &&
    c.meta_dataset_id && c.meta_capi_token &&
    c.wa_phone_number_id && c.wa_token
  );
  const incompleteCount = state.clients.filter(c => !setupComplete(c)).length;
  const projectCount = state.projects.filter(p => state.clients.some(c => c.id === p.client_id)).length;
  const rows = state.clients.map(c => {
    const id = esc(c.id);
    const isActive = c.active !== false;
    const projects = state.projects.filter(p => p.client_id === c.id);
    const integrations = [
      ["Meta Leads", Boolean(c.fb_page_id && c.fb_page_token)],
      ["CAPI", Boolean(c.meta_dataset_id && c.meta_capi_token)],
      ["WhatsApp", Boolean(c.wa_phone_number_id && c.wa_token)]
    ];
    const badges = integrations.map(([label, connected]) =>
      `<span class="client-integration-badge ${connected ? "is-connected" : "is-incomplete"}"><i class="fa-solid ${connected ? "fa-circle-check" : "fa-circle-exclamation"}" aria-hidden="true"></i>${label}</span>`
    ).join("");
    const builder = c.builder_name ? esc(c.builder_name) : "—";
    return `<tr>
      <td><div class="client-name-cell">
        <button type="button" class="client-expand-button" data-client-expand="${id}" aria-label="Show projects for ${esc(c.name)}" aria-expanded="false"><i class="fa-solid fa-chevron-right" aria-hidden="true"></i></button>
        <span class="client-name-details"><b>${esc(c.name)}</b><span>${builder}</span></span>
      </div></td>
      <td data-order="${projects.length}"><span class="client-project-count">${projects.length}</span></td>
      <td><div class="client-integration-list">${badges}</div></td>
      <td><span class="client-status-badge ${isActive ? "is-active" : "is-inactive"}"><i class="fa-solid ${isActive ? "fa-circle-check" : "fa-circle-minus"}" aria-hidden="true"></i>${isActive ? "Active" : "Inactive"}</span></td>
      <td><div class="client-row-actions">
        <button type="button" class="btn ghost sm" data-client-action="sync" data-client-id="${id}" aria-label="Sync Meta leads for ${esc(c.name)}"><i class="fa-solid fa-rotate" aria-hidden="true"></i><span>Sync leads</span></button>
        <button type="button" class="btn ghost sm" data-client-action="edit" data-client-id="${id}" aria-label="Edit ${esc(c.name)}"><i class="fa-solid fa-pen" aria-hidden="true"></i><span>Edit</span></button>
      </div></td>
    </tr>`;
  }).join("");
  $("#view").innerHTML = `
  <div class="clients-page-header">
    <div><p>Manage client connections, project details, and lead sources.</p></div>
    <button type="button" class="btn gold" onclick="clientModal()"><i class="fa-solid fa-plus" aria-hidden="true"></i><span>Add client</span></button>
  </div>
  <div class="kpis clients-summary">
    <div class="kpi"><span class="clients-summary-icon"><i class="fa-solid fa-building" aria-hidden="true"></i></span><div><div class="l">Total clients</div><div class="v">${state.clients.length}</div></div></div>
    <div class="kpi"><span class="clients-summary-icon is-green"><i class="fa-solid fa-circle-check" aria-hidden="true"></i></span><div><div class="l">Active clients</div><div class="v">${activeCount}</div></div></div>
    <div class="kpi"><span class="clients-summary-icon is-amber"><i class="fa-solid fa-plug-circle-exclamation" aria-hidden="true"></i></span><div><div class="l">Setup needed</div><div class="v">${incompleteCount}</div></div></div>
    <div class="kpi"><span class="clients-summary-icon is-blue"><i class="fa-solid fa-city" aria-hidden="true"></i></span><div><div class="l">Total projects</div><div class="v">${projectCount}</div></div></div>
  </div>
  <section class="card clients-table-card" aria-label="Client directory">
    <div class="clients-table-heading"><div><h3>Client directory</h3><p>Expand a client to view and manage its projects.</p></div></div>
    <div class="clients-table-wrap"><table id="clientsTable" class="clients-table">
      <thead><tr><th>Client / Builder</th><th>Projects</th><th>Integrations</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
  </section>`;
  clientsDataTable = new DataTable("#clientsTable", {
    autoWidth: false,
    pageLength: 10,
    lengthMenu: [[5, 10, 25, 50], [5, 10, 25, 50]],
    order: [[0, "asc"]],
    pagingType: "simple_numbers",
    columnDefs: [{ targets: 4, orderable: false, searchable: false }],
    language: {
      search: "Search clients:",
      searchPlaceholder: "Client or builder name...",
      lengthMenu: "Show _MENU_ clients",
      info: "Showing _START_ to _END_ of _TOTAL_ clients",
      infoEmpty: "No clients to show",
      infoFiltered: "(filtered from _MAX_ total clients)",
      zeroRecords: "No clients match your search",
      emptyTable: "No clients yet. Add a client to get started."
    }
  });
  $("#clientsTable").addEventListener("click", event => {
    const expandButton = event.target.closest("[data-client-expand]");
    if (expandButton) {
      toggleClientProjects(expandButton.dataset.clientExpand, expandButton);
      return;
    }
    const actionButton = event.target.closest("[data-client-action]");
    if (!actionButton) return;
    const { clientAction, clientId, projectId } = actionButton.dataset;
    if (clientAction === "edit") clientModal(clientId);
    else if (clientAction === "sync") syncMeta(clientId);
    else if (clientAction === "add-project") projectModal(clientId);
    else if (clientAction === "edit-project") projectModal(clientId, projectId);
  });
}
function destroyClientsDataTable() {
  if (clientsDataTable) { clientsDataTable.destroy(); clientsDataTable = null; }
}
function toggleClientProjects(clientId, button) {
  if (!clientsDataTable) return;
  const row = clientsDataTable.row(button.closest("tr"));
  if (row.child.isShown()) {
    row.child.hide();
    button.setAttribute("aria-expanded", "false");
    button.classList.remove("is-expanded");
    return;
  }
  const client = state.clients.find(c => c.id === clientId);
  if (!client) return;
  row.child(renderClientProjects(client)).show();
  button.setAttribute("aria-expanded", "true");
  button.classList.add("is-expanded");
}
function renderClientProjects(client) {
  const projects = state.projects.filter(p => p.client_id === client.id);
  const rows = projects.map(p => {
    const brochure = safeExternalUrl(p.brochure_url);
    return `<tr>
      <td><b>${esc(p.name)}</b><span class="project-detail-line">${esc(p.config || "Configuration not set")}</span></td>
      <td>${esc(p.location || "—")}</td>
      <td>${esc(p.price_range || "—")}</td>
      <td>${brochure ? `<a class="project-link" href="${esc(brochure)}" target="_blank" rel="noopener noreferrer"><i class="fa-solid fa-file-pdf" aria-hidden="true"></i><span>Brochure</span></a>` : `<span class="project-not-set">Not added</span>`}</td>
      <td>${p.fb_form_ids ? `<span class="project-form-id" title="${esc(p.fb_form_ids)}">${esc(p.fb_form_ids)}</span>` : `<span class="project-not-set">Not set</span>`}</td>
      <td><span class="client-status-badge ${p.active === false ? "is-inactive" : "is-active"}">${p.active === false ? "Inactive" : "Active"}</span></td>
      <td><button type="button" class="btn ghost sm" data-client-action="edit-project" data-client-id="${esc(client.id)}" data-project-id="${esc(p.id)}" aria-label="Edit ${esc(p.name)}"><i class="fa-solid fa-pen" aria-hidden="true"></i><span>Edit</span></button></td>
    </tr>`;
  }).join("");
  return `<div class="client-project-panel">
    <div class="client-project-heading"><div><h4>Projects for ${esc(client.name)}</h4><p>${projects.length} ${projects.length === 1 ? "project" : "projects"}</p></div>
      <button type="button" class="btn gold sm" data-client-action="add-project" data-client-id="${esc(client.id)}"><i class="fa-solid fa-plus" aria-hidden="true"></i><span>Add project</span></button>
    </div>
    ${projects.length ? `<div class="client-project-table-wrap"><table class="client-project-table"><thead><tr><th>Project</th><th>Location</th><th>Price range</th><th>Brochure</th><th>Meta form IDs</th><th>Status</th><th>Actions</th></tr></thead><tbody>${rows}</tbody></table></div>` : `<div class="client-project-empty"><i class="fa-solid fa-city" aria-hidden="true"></i><span>No projects added yet.</span></div>`}
  </div>`;
}
function safeExternalUrl(value) {
  if (!value) return "";
  try {
    const url = new URL(value, location.href);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : "";
  } catch (e) { return "" }
}
function fld(id, label, val, ph = "", full = false, type = "text") { return `<div class="${full ? "full" : ""}"><label>${label}</label><input class="in" type="${type}" id="${id}" value="${esc(val ?? "")}" placeholder="${esc(ph)}"></div>` }


function clientModal(id) {
  const c = state.clients.find(x => x.id === id) || { wa_template_welcome: "lead_welcome", wa_template_lang: "en", active: true };

  modal(`<section class="client-settings-modal"><h3 style="margin-top:0">${id ? "Edit" : "Add"} Client</h3><div class="form-grid">
    ${fld("c_name", "Client / Project brand name *", c.name, "Enter client / project name", true)}
    ${fld("c_builder", "Builder name", c.builder_name)}
    <div><label>Active</label><select class="in" id="c_active"><option value="true">Yes</option><option value="false" ${c.active === false ? "selected" : ""}>No</option></select></div>
    <div class="full sec" style="margin:6px 0 0">Meta Lead Ads</div>
    ${fld("c_page", "Facebook Page ID", c.fb_page_id, "1234567890")}
    ${fld("c_ptoken", "Page Access Token", c.fb_page_token, "EAAG…")}
    <div class="full sec" style="margin:6px 0 0">Meta CAPI — junk/quality feedback</div>
    ${fld("c_ds", "CRM Dataset (Pixel) ID", c.meta_dataset_id)}
    ${fld("c_ctoken", "System User Token (CAPI)", c.meta_capi_token, "EAAG…")}
    <div class="full sec" style="margin:6px 0 0">WhatsApp Cloud API</div>
    ${fld("c_wpn", "Phone Number ID", c.wa_phone_number_id)}
    ${fld("c_wtoken", "WhatsApp Token", c.wa_token, "EAAG…")}
    ${fld("c_tpl", "Welcome template name", c.wa_template_welcome)}
    ${fld("c_lang", "Template language", c.wa_template_lang, "en / hi / en_US")}
  </div><p class="small mute">Tokens save hone ke baad masked dikhenge (security). Badalna ho to naya paste karo.</p>
  <div class="row client-modal-actions" style="justify-content:flex-end;margin-top:10px">${id ? `<button class="btn red sm" style="margin-right:auto" onclick="delItem('client','${id}')"><i class="fa-solid fa-trash" aria-hidden="true"></i><span>Delete client</span></button>` : ""}<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn gold" onclick="saveClient('${id || ""}')"><i class="fa-solid fa-check" aria-hidden="true"></i><span>Save client</span></button></div></section>`);
}


async function saveClient(id) {
  const v = k => $("#" + k).value.trim() || null;
  const client = { name: v("c_name"), builder_name: v("c_builder"), active: $("#c_active").value === "true", fb_page_id: v("c_page"), fb_page_token: v("c_ptoken"), meta_dataset_id: v("c_ds"), meta_capi_token: v("c_ctoken"), wa_phone_number_id: v("c_wpn"), wa_token: v("c_wtoken"), wa_template_welcome: v("c_tpl") || "lead_welcome", wa_template_lang: v("c_lang") || "en" };
  if (!client.name) return toast("Name daalo"); if (id) client.id = id;
  await api("save_client", { client }); closeModal(); toast("Client saved"); await reloadMeta(); renderClients();
}
function projectModal(cid, id) {
  const p = state.projects.find(x => x.id === id) || { client_id: cid, visit_slots: "11:00 AM,01:00 PM,04:00 PM,06:00 PM" };
  modal(`<section class="project-settings-modal"><h3 style="margin-top:0">${id ? "Edit" : "Add"} Project — ${esc(cName(cid))}</h3><div class="form-grid">
    ${fld("p_name", "Project name", p.name)}${fld("p_loc", "Location", p.location, "Ramol, Ahmedabad")}
    ${fld("p_conf", "Configuration", p.config, "2 & 3 BHK")}${fld("p_price", "Price range", p.price_range, "₹45 L – ₹75 L")}
    ${fld("p_amen", "Amenities", p.amenities, "Clubhouse, Gym, Garden", true)}
    ${fld("p_addr", "Site address", p.site_address, "", true)}
    ${fld("p_map", "Google Maps link", p.map_link)}${fld("p_broch", "Brochure PDF public link", p.brochure_url, "https://…/brochure.pdf")}
    ${fld("p_slots", "Visit time slots (comma)", p.visit_slots, "", true)}
    ${fld("p_forms", "Meta Lead Form IDs (comma) — kaunsa form kis project ka", p.fb_form_ids, "", true)}
    <div class="full"><label>"Project Details" WhatsApp reply (khali = auto banega)</label><textarea class="in" rows="5" id="p_det">${esc(p.details_text || "")}</textarea></div>
  </div><div class="row project-modal-actions" style="justify-content:flex-end;margin-top:10px">${id ? `<button class="btn red sm" style="margin-right:auto" onclick="delItem('project','${id}')"><i class="fa-solid fa-trash" aria-hidden="true"></i><span>Delete project</span></button>` : ""}<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn gold" onclick="saveProject('${cid}','${id || ""}')"><i class="fa-solid fa-check" aria-hidden="true"></i><span>Save project</span></button></div></section>`);
}
async function saveProject(cid, id) {
  const v = k => $("#" + k).value.trim() || null;
  const project = { client_id: cid, name: v("p_name"), location: v("p_loc"), config: v("p_conf"), price_range: v("p_price"), amenities: v("p_amen"), site_address: v("p_addr"), map_link: v("p_map"), brochure_url: v("p_broch"), visit_slots: v("p_slots"), fb_form_ids: v("p_forms"), details_text: v("p_det") };
  if (!project.name) return toast("Name daalo"); if (id) project.id = id;
  await api("save_project", { project }); closeModal(); toast("Project saved"); await reloadMeta(); renderClients();
}
async function delItem(what, id) { if (!confirm("Are you sure?")) return; await api("delete", { what, id }); closeModal(); await reloadMeta(); refresh() }
async function syncMeta(cid) { const r = await api("sync_meta", { client_id: cid }); toast(`${r.forms} forms check kiye · ${r.queued} nayi leads aa rahi hai`) }
async function reloadMeta() { const j = await api("bootstrap"); Object.assign(state, { clients: j.clients, projects: j.projects || [], team: j.team || [] }) }

/* ---------------- TEAM ---------------- */
function renderTeam() {
  destroyTeamDataTable();
  const active = state.team.filter(t => t.active !== false).length;
  const telecallers = state.team.filter(t => t.role === "telecaller" && t.active !== false).length;
  const assignedOpenLeads = state.leads.filter(l => l.assigned_to && !["junk", "not_interested", "booked", "lost"].includes(l.status)).length;
  const rows = state.team.map(t => {
    const openLeads = state.leads.filter(l => l.assigned_to === t.id && !["junk", "not_interested", "booked", "lost"].includes(l.status)).length;
    const clients = t.client_ids?.length ? t.client_ids.map(cName).map(esc).join(", ") : "All clients";
    return `<tr>
      <td><div class="team-member-name"><span class="team-member-avatar"><i class="fa-solid fa-user" aria-hidden="true"></i></span><b>${esc(t.name)}</b></div></td>
      <td>${esc(t.phone || "—")}</td>
      <td><span class="team-role-badge ${t.role === "admin" ? "is-admin" : "is-telecaller"}">${esc(t.role)}</span></td>
      <td class="team-client-cell">${clients}</td>
      <td data-order="${openLeads}"><span class="team-lead-count ${openLeads ? "has-leads" : ""}">${openLeads}</span></td>
      <td><span class="team-status-badge ${t.active === false ? "is-inactive" : "is-active"}"><i class="fa-solid ${t.active === false ? "fa-circle-minus" : "fa-circle-check"}" aria-hidden="true"></i>${t.active === false ? "Inactive" : "Active"}</span></td>
      <td><button type="button" class="btn ghost sm" onclick="teamModal('${esc(t.id)}')" aria-label="Edit ${esc(t.name)}"><i class="fa-solid fa-pen" aria-hidden="true"></i><span>Edit</span></button></td>
    </tr>`;
  }).join("");
  $("#view").innerHTML = `<section class="team-page">
    <div class="page-intro team-page-intro">
      <div><h2>Team members</h2><p>Nayi Meta lead automatically us telecaller ko jaati hai jiske paas sabse kam open leads hai.</p></div>
      <button type="button" class="btn gold" onclick="teamModal()"><i class="fa-solid fa-plus" aria-hidden="true"></i><span>Add member</span></button>
    </div>
    <div class="kpis team-summary">
      <div class="kpi"><div class="l">Team members</div><div class="v">${state.team.length}</div><div class="s">Admins and telecallers</div></div>
      <div class="kpi"><div class="l">Active members</div><div class="v">${active}</div><div class="s">Can access the workspace</div></div>
      <div class="kpi"><div class="l">Active telecallers</div><div class="v">${telecallers}</div><div class="s">Available for lead assignment</div></div>
      <div class="kpi"><div class="l">Assigned open leads</div><div class="v">${assignedOpenLeads}</div><div class="s">Across the current lead list</div></div>
    </div>
    <section class="card ops-table-card team-table-card" aria-labelledby="teamTableTitle">
      <div class="page-section-heading"><div><h2 id="teamTableTitle">Member directory</h2><p>Roles, client access, workload and account status</p></div><span class="page-count-badge">${state.team.length} members</span></div>
      <div class="page-table-wrap"><table id="teamTable" class="page-data-table team-table">
        <thead><tr><th>Member</th><th>Phone</th><th>Role</th><th>Client access</th><th>Open leads</th><th>Account</th><th>Action</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </section>
  </section>`;
  teamDataTable = new DataTable("#teamTable", {
    autoWidth: false,
    pageLength: 10,
    lengthMenu: [[5, 10, 25, 50], [5, 10, 25, 50]],
    order: [[0, "asc"]],
    pagingType: "simple_numbers",
    columnDefs: [{ targets: 6, orderable: false, searchable: false }],
    language: {
      search: "Search team:",
      searchPlaceholder: "Name, phone, role, client...",
      lengthMenu: "Show _MENU_",
      info: "Showing _START_ to _END_ of _TOTAL_ members",
      infoEmpty: "No team members to show",
      infoFiltered: "(filtered from _MAX_ total members)",
      zeroRecords: "No team members match your search",
      emptyTable: "No team members yet"
    }
  });
}
function destroyTeamDataTable() {
  if (teamDataTable) { teamDataTable.destroy(); teamDataTable = null; }
}
function teamModal(id) {
  const t = state.team.find(x => x.id === id) || { role: "telecaller", client_ids: [], active: true };
  modal(`<section class="team-settings-modal"><h3 style="margin-top:0">${id ? "Edit" : "Add"} Team Member</h3><div class="form-grid">
    ${fld("t_name", "Name", t.name)}${fld("t_phone", "Phone", t.phone)}
    <div><label>Role</label><select class="in" id="t_role"><option value="telecaller">Telecaller</option><option value="admin" ${t.role === "admin" ? "selected" : ""}>Admin</option></select></div>
    ${fld("t_pin", id ? "New PIN (khali = same)" : "Login PIN (4-6 digit)", "", "", "", "password")}
    <div class="full"><label>Kaunse clients ki leads dikhe (kuch select nahi = sab)</label>${state.clients.map(c => `<label style="display:inline-block;margin:4px 12px 0 0;color:var(--ink)"><input type="checkbox" class="t_c" value="${c.id}" ${t.client_ids?.includes(c.id) ? "checked" : ""}> ${esc(c.name)}</label>`).join("")}</div>
    <div><label>Active</label><select class="in" id="t_active"><option value="true">Yes</option><option value="false" ${t.active === false ? "selected" : ""}>No</option></select></div>
  </div><div class="row team-modal-actions" style="justify-content:flex-end;margin-top:12px">${id ? `<button class="btn red sm" style="margin-right:auto" onclick="delItem('team','${id}')">Delete</button>` : ""}<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn gold" onclick="saveTeam('${id || ""}')">Save</button></div></section>`);
}
async function saveTeam(id) {
  const member = { name: $("#t_name").value.trim(), phone: $("#t_phone").value.trim(), role: $("#t_role").value, pin: $("#t_pin").value.trim() || undefined, client_ids: [...document.querySelectorAll(".t_c:checked")].map(x => x.value), active: $("#t_active").value === "true" };
  if (!member.name) return toast("Name daalo"); if (!id && !member.pin) return toast("PIN daalo"); if (id) member.id = id;
  await api("save_team", { member }); closeModal(); toast("Saved"); await reloadMeta(); renderTeam();
}

/* ---------------- SETUP GUIDE (in-app) ---------------- */
function renderSetup() {
  const base = SUPABASE_URL || "https://YOUR-PROJECT.supabase.co";
  $("#view").innerHTML = `<div class="card"><h3>Webhook URLs (Meta App me daalne hai)</h3>
   <div class="kv" style="grid-template-columns:170px 1fr"><span>Lead Ads (Page → leadgen)</span><code>${base}/functions/v1/meta-lead-webhook</code>
   <span>WhatsApp (messages)</span><code>${base}/functions/v1/whatsapp-webhook</code>
   <span>Verify token</span><code>META_VERIFY_TOKEN secret jo aapne set kiya</code></div></div>
   <div class="card"><h3>Junk kam kaise hoga (Meta CAPI)</h3><div class="small" style="line-height:1.7">
   1. Har client ke liye Events Manager me <b>CRM dataset</b> banao → Dataset ID + System User token client settings me daalo.<br>
   2. CRM har status change pe Meta ko event bhejta hai: <code>Lead → wa_engaged → contacted → qualified_lead → visit_scheduled → site_visit_done → booking_done</code> aur junk pe <code>junk_lead</code>.<br>
   3. Events Manager → dataset → <b>"Conversion Leads" setup</b> me apna target stage chuno (recommended: <code>visit_scheduled</code> ya <code>qualified_lead</code>).<br>
   4. Meta ko ~1-2 din data verify karne me lagte hai, phir campaign ka performance goal <b>"Maximise number of conversion leads"</b> karo.<br>
   5. Telecallers ko roz junk mark karna zaroori hai — jitna accurate data, utna better lead quality.</div></div>`;
}

/* ---------------- MODAL ---------------- */
function modal(html) { $("#modalBox").innerHTML = html; $("#modal").classList.remove("hidden") }
function closeModal() { $("#modal").classList.add("hidden") }
$("#modal").addEventListener("click", e => { if (e.target.id === "modal") closeModal() });


/* ---------------- AUTO REFRESH (har 30 sec nayi leads check) ---------------- */
setInterval(async () => {
  if (!state.token || DEMO || !["dashboard", "leads", "followups"].includes(state.page)) return;
  if ($("#drawer").classList.contains("open") || !$("#modal").classList.contains("hidden")) return;
  try {
    const before = new Set(state.leads.map(l => l.id));
    const j = await api("leads", { client_id: state.client || undefined });
    const fresh = (j.leads || []).filter(l => !before.has(l.id));
    state.leads = j.leads || [];
    if (fresh.length) {
      toast(`🔔 ${fresh.length} nayi lead aayi — ${fresh[0].name || fresh[0].phone || ""}`);
      try { const a = new AudioContext(), o = a.createOscillator(); o.connect(a.destination); o.frequency.value = 880; o.start(); setTimeout(() => o.stop(), 250) } catch (e) { }
      document.title = `(${fresh.length}) Nayi lead — Lavista CRM`; setTimeout(() => document.title = "Lavista Lead CRM", 8000);
    }
    if (state.page === "leads") drawTable(); else if (state.page === "dashboard") renderDash(); else renderFollow();
  } catch (e) { }
}, 30000);

/* ---------------- START ---------------- */
if (DEMO) $("#demoNote").innerHTML = "Demo mode · Admin PIN <b>1234</b> · Telecaller PIN <b>1111</b>";
(async () => { try { const s = JSON.parse(sessionStorage.getItem("lc_session") || "null"); if (s && !DEMO) { state.token = s.token; state.me = s.user; await boot(); } } catch (e) { } })();
