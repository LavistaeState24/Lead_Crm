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
let teamDataTable = null;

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
  $("#nav").innerHTML = pages.map(([k, icon, label]) => `<button type="button" class="nav-link" data-p="${k}" onclick="go('${k}')"><i class="fa-solid ${icon}" aria-hidden="true"></i><span>${label}</span></button>`).join("");
  go(state.page);
}
function go(p) { state.page = p; state.sel.clear(); document.querySelectorAll("#nav button").forEach(b => { const active = b.dataset.p === p; b.classList.toggle("active", active); if (active) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }); refresh(); }

async function refresh() {
  destroyTeamTable();
  const titles = { dashboard: "Dashboard", leads: "Leads", followups: "Aaj ke Follow-ups", visits: "Site Visits", clients: "Clients & Projects", team: "Team", setup: "Setup Guide" };
  $("#pageTitle").textContent = titles[state.page];
  $("#view").innerHTML = `<div class="empty">Loading…</div>`;
  if (["dashboard", "leads", "followups"].includes(state.page)) {
    const j = await api("leads", { client_id: state.client || undefined }); state.leads = j.leads || [];
  }
  ({ dashboard: renderDash, leads: renderLeads, followups: renderFollow, visits: renderVisits, clients: renderClients, team: renderTeam, setup: renderSetup })[state.page]();
}
function destroyTeamTable() {
  if (teamDataTable) { teamDataTable.destroy(); teamDataTable = null; }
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
  const per = state.clients.filter(c => !state.client || c.id === state.client).map(c => {
    const cl = L.filter(l => l.client_id === c.id), m = cl.length || 1, j = cl.filter(l => l.status === "junk").length;
    const v = cl.filter(l => ["visit_scheduled", "visit_done", "booked"].includes(l.status)).length;
    return `<tr><td><b>${esc(c.name)}</b></td><td>${cl.length}</td><td>${cl.filter(l => new Date(l.created_at).toDateString() === today).length}</td>
      <td>${v} <span class="mute small">(${Math.round(v / m * 100)}%)</span></td><td>${cl.filter(l => l.status === "booked").length}</td>
      <td style="width:170px"><div class="row"><div class="bar" style="flex:1"><i style="width:${j / m * 100}%;background:${j / m > .3 ? "var(--red)" : j / m > .15 ? "var(--amber)" : "var(--green)"}"></i></div><b class="small">${Math.round(j / m * 100)}%</b></div></td></tr>`;
  }).join("");
  const order = ["new", "wa_sent", "wa_engaged", "contacted", "interested", "visit_scheduled", "visit_done", "booked", "not_interested", "junk"];
  const max = Math.max(1, ...order.map(cnt));
  $("#view").innerHTML = `
  <div class="kpis">
    ${kpi("Total Leads", L.length, `${todayN} aaj aayi`)}
    ${kpi("WhatsApp Engaged", engaged, `${Math.round(engaged / n * 100)}% ne reply kiya`)}
    ${kpi("Site Visits", visits, `${cnt("visit_done")} visit done`)}
    ${kpi("Bookings", cnt("booked"), `${(cnt("booked") / n * 100).toFixed(1)}% conversion`)}
    ${kpi("Junk Ratio", Math.round(junk / n * 100) + "%", `${junk} junk leads → Meta ko bheje`)}
    ${kpi("🔥 Pending Calls", hot, "follow-up due / call-back")}
  </div>
  <div class="grid2">
    <div class="card"><h3>Client-wise Performance</h3>
      <table><tr><th>Client</th><th>Leads</th><th>Today</th><th>Visits</th><th>Booked</th><th>Junk %</th></tr>${per || `<tr><td colspan=6 class="empty">No clients</td></tr>`}</table></div>
    <div class="card"><h3>Lead Funnel</h3>
      ${order.map(s => `<div class="funnel-row"><span>${pill(s)}</span><div class="bar"><i style="width:${cnt(s) / max * 100}%;background:${STATUS[s].c}"></i></div><b>${cnt(s)}</b></div>`).join("")}
      <div class="mute small" style="margin-top:10px">Har status change Meta Conversions API ko jaata hai → Meta "Conversion Leads" se junk kam karta hai.</div>
    </div>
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
  const f = state.f, q = f.q.toLowerCase();
  return state.leads.filter(l => (!f.status || l.status === f.status)
    && (!f.tc || (f.tc === "none" ? !l.assigned_to : l.assigned_to === f.tc))
    && (!q || [l.name, l.phone, l.email, l.city, l.campaign_name, l.ad_name].join(" ").toLowerCase().includes(q))
    && (!f.date || new Date(l.created_at) >= cutoff(f.date)));
}
function cutoff(k) { if (k === "today") { const d = new Date(); d.setHours(0, 0, 0, 0); return d } return new Date(Date.now() - ({ "7d": 7, "30d": 30 }[k]) * 864e5) }
function renderLeads() {
  const rows = filtered();
  const isA = state.me.role === "admin";
  $("#view").innerHTML = `
  <div class="filters">
    <input class="in" style="width:220px" placeholder="Name / phone / campaign" value="${esc(state.f.q)}" oninput="state.f.q=this.value;drawTable()">
    <select class="in" onchange="state.f.status=this.value;drawTable()"><option value="">All Status</option>${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${state.f.status === k ? "selected" : ""}>${v.l}</option>`).join("")}</select>
    <select class="in" onchange="state.f.date=this.value;drawTable()"><option value="">All time</option><option value="today">Today</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option></select>
    ${isA ? `<select class="in" onchange="state.f.tc=this.value;drawTable()"><option value="">All Telecallers</option><option value="none">Unassigned</option>${state.team.filter(t => t.role === "telecaller").map(t => `<option value="${t.id}">${esc(t.name)}</option>`).join("")}</select>` : ""}
    <span style="flex:1"></span>
    <button class="btn ghost sm" onclick="exportCSV()">Download CSV</button>
    <button class="btn gold sm" onclick="addLeadModal()">Add Lead</button>
  </div>
  <div id="bulk"></div>
  <div class="card" style="padding:0;overflow:auto"><table id="ltable"></table></div>`;
  drawTable();
}
function drawTable() {
  const rows = filtered();
  $("#bulk").innerHTML = state.sel.size ? `<div class="bulk"><b>${state.sel.size} selected</b>
     <select class="in" id="bulkReason" style="width:auto">${JUNK_REASONS.map(r => `<option>${r}</option>`).join("")}</select>
     <button class="btn red sm" onclick="bulk('junk')">Mark Junk → Meta</button>
     <button class="btn ghost sm" onclick="bulk('not_interested')">Not Interested</button>
     <button class="btn ghost sm" onclick="state.sel.clear();drawTable()">Clear</button></div>` : "";
  const now = new Date();
  $("#ltable").innerHTML = `<tr><th><input type="checkbox" onchange="rowsAll(this.checked)"></th><th>Lead</th><th>Phone</th><th>Client / Project</th><th>Campaign / Ad</th><th>Status</th><th>Telecaller</th><th>Aayi</th></tr>` +
    (rows.length ? rows.slice(0, 500).map(l => `<tr class="click" onclick="openLead('${l.id}')">
     <td onclick="event.stopPropagation()"><input type="checkbox" ${state.sel.has(l.id) ? "checked" : ""} onchange="this.checked?state.sel.add('${l.id}'):state.sel.delete('${l.id}');drawTable()"></td>
     <td><b>${esc(l.name || "—")}</b>${l.next_followup && new Date(l.next_followup) <= now && !["junk", "not_interested", "booked", "lost"].includes(l.status) ? ` <span class="hot">● CALL</span>` : ""}<div class="mute small">${esc(l.city || "")} ${l.budget ? "· " + esc(l.budget) : ""}</div></td>
     <td>${esc(l.phone || "")}</td>
     <td>${esc(cName(l.client_id))}<div class="mute small">${esc(pName(l.project_id))}</div></td>
     <td class="small">${esc(l.campaign_name || l.source)}<div class="mute">${esc(l.ad_name || "")}</div></td>
     <td>${pill(l.status)}</td><td class="small">${l.assigned_to ? esc(tName(l.assigned_to)) : '<span class="mute">—</span>'}</td>
     <td class="small mute">${fmt(l.created_at)}</td></tr>`).join("") : `<tr><td colspan=8 class="empty">No Lead found</td></tr>`);
}
function rowsAll(v) { filtered().forEach(l => v ? state.sel.add(l.id) : state.sel.delete(l.id)); drawTable() }
async function bulk(status) {
  const r = await api("bulk_status", { ids: [...state.sel], status, junk_reason: $("#bulkReason")?.value });
  toast(`${r.updated} leads updated · Meta ko feedback gaya`); state.sel.clear(); refresh();
}
function exportCSV() {
  const cols = ["name", "phone", "email", "city", "budget", "status", "junk_reason", "campaign_name", "ad_name", "created_at"];
  const rows = filtered().map(l => [...cols.map(c => l[c] ?? ""), cName(l.client_id), pName(l.project_id), tName(l.assigned_to)]);
  const csv = [[...cols, "client", "project", "telecaller"], ...rows].map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" })); a.download = "leads.csv"; a.click();
}

/* ---------------- FOLLOW-UPS ---------------- */
function renderFollow() {
  const now = new Date(), end = new Date(); end.setHours(23, 59, 59);
  const open = l => !["junk", "not_interested", "booked", "lost"].includes(l.status);
  const due = state.leads.filter(l => open(l) && l.next_followup && new Date(l.next_followup) <= end).sort((a, b) => new Date(a.next_followup) - new Date(b.next_followup));
  const fresh = state.leads.filter(l => ["new", "wa_sent", "wa_engaged"].includes(l.status)).sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
  const list = (arr, empty) => arr.length ? `<table>${arr.map(l => `<tr class="click" onclick="openLead('${l.id}')"><td><b>${esc(l.name || "—")}</b><div class="mute small">${esc(cName(l.client_id))} · ${esc(pName(l.project_id))}</div></td><td>${esc(l.phone || "")}</td><td>${pill(l.status)}</td><td class="small ${new Date(l.next_followup) < now ? "hot" : "mute"}">${l.next_followup ? fmt(l.next_followup) : fmt(l.created_at)}</td><td><a class="btn sm green" href="tel:+${l.phone}" onclick="event.stopPropagation()">📞 Call</a></td></tr>`).join("")}</table>` : `<div class="empty">${empty}</div>`;
  $("#view").innerHTML = `<div class="card"><h3>🔥 Call-back / Follow-up due (${due.length})</h3>${list(due, "Sab follow-ups done 👍")}</div>
    <div class="card"><h3>🆕 Fresh leads — abhi call nahi hua (${fresh.length})</h3>${list(fresh, "Koi fresh lead pending nahi")}</div>`;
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
    <a class="btn green" href="tel:+${esc(l.phone)}">📞 Call</a>
    <a class="btn ghost" target="_blank" href="https://wa.me/${esc(l.phone)}">WA</a>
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
  modal(`<h3 style="margin-top:0">Add New Lead</h3><div class="form-grid">
   <div><label>Client</label><select class="in" id="nl_c" onchange="$('#nl_p').innerHTML=projOpts(this.value)">${state.clients.map(c => `<option value="${c.id}" ${c.id === cid ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></div>
   <div><label>Project</label><select class="in" id="nl_p">${projOpts(cid)}</select></div>
   <div><label>Name</label><input class="in" id="nl_n" placeholder="Enter lead name"></div>
   <div><label>Phone</label><input class="in" id="nl_ph" placeholder="Enter mobile number"></div>
   <div><label>City</label><input class="in" id="nl_city" placeholder="Enter city name"></div>
   <div><label>Source</label><select class="in" id="nl_s"><option>manual</option><option>walk-in</option><option>reference</option><option>99acres</option><option>magicbricks</option><option>housing</option><option>google</option></select></div>
   <div class="full"><label>Notes</label><textarea class="in" id="nl_notes" placeholder="Add any additional details or notes about this lead..."></textarea></div></div>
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
  const from = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), to = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  const j = await api("visits", { from, to, client_id: state.client || undefined });
  const by = {}; (j.visits || []).forEach(v => (by[v.visit_date] = by[v.visit_date] || []).push(v));
  const todayISO = new Date().toISOString().slice(0, 10);
  const vs = j.visits || [];
  $("#view").innerHTML = `<div class="kpis">
     <div class="kpi"><div class="l">Aaj ki visits</div><div class="v">${(by[todayISO] || []).filter(v => v.status === "scheduled").length}</div></div>
     <div class="kpi"><div class="l">Upcoming (scheduled)</div><div class="v">${vs.filter(v => v.status === "scheduled" && v.visit_date >= todayISO).length}</div></div>
     <div class="kpi"><div class="l">WhatsApp se book</div><div class="v">${vs.filter(v => v.booked_via === "whatsapp").length}</div></div>
     <div class="kpi"><div class="l">Visit done</div><div class="v">${vs.filter(v => v.status === "done").length}</div></div></div>
   ${Object.keys(by).sort().map(d => `<div class="visit-day"><h4>${d === todayISO ? "🟢 TODAY — " : ""}${fmtD(d)}</h4>${by[d].map(v => `
     <div class="vcard"><div class="time">${esc(v.visit_time || "")}</div>
       <div style="flex:1;cursor:pointer" onclick="openLead('${v.lead_id}')"><b>${esc(v.lc_leads?.name || "—")}</b> <span class="mute small">${esc(v.lc_leads?.phone || "")}</span>
       <div class="small mute">${esc(cName(v.client_id))} · ${esc(pName(v.project_id))} · via ${esc(v.booked_via)} · ${esc(tName(v.lc_leads?.assigned_to))}</div></div>
       <span class="pill" style="background:#f1ece4">${esc(v.status)}</span>
       ${v.status === "scheduled" ? `<button class="btn sm green" onclick="visitSt('${v.id}','done')">✓ Done</button><button class="btn sm ghost" onclick="visitSt('${v.id}','no_show')">No-show</button>` : ""}
     </div>`).join("")}</div>`).join("") || `<div class="empty">Koi site visit scheduled nahi</div>`}`;
}
async function visitSt(id, status) { await api("update_visit", { id, status }); toast(status === "done" ? "Visit done → Meta ko 'site_visit_done'" : "Updated"); renderVisits() }

/* ---------------- CLIENTS & PROJECTS ---------------- */
function renderClients() {
  $("#view").innerHTML = `<div class="row" style="margin-bottom:12px"><span class="mute">Har builder/developer ek client. Har client ka apna Meta Page, Dataset aur WhatsApp number.</span><span style="flex:1"></span><button class="btn gold sm" onclick="clientModal()">+ Add Client</button></div>
  ${state.clients.map(c => {
    const ps = state.projects.filter(p => p.client_id === c.id); const ok = (v) => v ? "✅" : "❌"; return `<div class="card">
    <div class="row"><h3 style="margin:0;flex:1">${esc(c.name)} ${c.active === false ? '<span class="pill" style="background:#eee">inactive</span>' : ""}</h3>
      <button class="btn ghost sm" onclick="syncMeta('${c.id}')">⟳ Meta se leads sync</button>
      <button class="btn ghost sm" onclick="clientModal('${c.id}')">Edit</button></div>
    <div class="small mute" style="margin:8px 0">${ok(c.fb_page_id && c.fb_page_token)} Meta Leads &nbsp; ${ok(c.meta_dataset_id && c.meta_capi_token)} CAPI (junk feedback) &nbsp; ${ok(c.wa_phone_number_id && c.wa_token)} WhatsApp &nbsp; · Template: <code>${esc(c.wa_template_welcome)}</code></div>
    <table><tr><th>Project</th><th>Location</th><th>Config / Price</th><th>Brochure</th><th>Form IDs</th><th></th></tr>
    ${ps.map(p => `<tr><td><b>${esc(p.name)}</b></td><td class="small">${esc(p.location || "")}</td><td class="small">${esc(p.config || "")}<div class="mute">${esc(p.price_range || "")}</div></td><td>${p.brochure_url ? `<a href="${esc(p.brochure_url)}" target="_blank">PDF</a>` : "❌"}</td><td class="small mute">${esc(p.fb_form_ids || "")}</td><td><button class="btn ghost sm" onclick="projectModal('${c.id}','${p.id}')">Edit</button></td></tr>`).join("")}
    </table><button class="btn sm" style="margin-top:10px" onclick="projectModal('${c.id}')">+ Project</button></div>`
  }).join("") || `<div class="empty">Pehla client add karo</div>`}`;
}
function fld(id, label, val, ph = "", full = false, type = "text") { return `<div class="${full ? "full" : ""}"><label for="${id}">${label}</label><input class="in" type="${type}" id="${id}" value="${esc(val ?? "")}" placeholder="${esc(ph)}"></div>` }
function clientModal(id) {
  const c = state.clients.find(x => x.id === id) || { wa_template_welcome: "lead_welcome", wa_template_lang: "en", active: true };
  modal(`<h3 style="margin-top:0">${id ? "Edit" : "Add"} Client</h3><div class="form-grid">
    ${fld("c_name", "Client / Project brand name", c.name, "Sanidhya Sky", true)}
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
  <div class="row" style="justify-content:flex-end;margin-top:10px">${id ? `<button class="btn red sm" style="margin-right:auto" onclick="delItem('client','${id}')">Delete</button>` : ""}<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn gold" onclick="saveClient('${id || ""}')">Save</button></div>`);
}
async function saveClient(id) {
  const v = k => $("#" + k).value.trim() || null;
  const client = { name: v("c_name"), builder_name: v("c_builder"), active: $("#c_active").value === "true", fb_page_id: v("c_page"), fb_page_token: v("c_ptoken"), meta_dataset_id: v("c_ds"), meta_capi_token: v("c_ctoken"), wa_phone_number_id: v("c_wpn"), wa_token: v("c_wtoken"), wa_template_welcome: v("c_tpl") || "lead_welcome", wa_template_lang: v("c_lang") || "en" };
  if (!client.name) return toast("Name daalo"); if (id) client.id = id;
  await api("save_client", { client }); closeModal(); toast("Client saved"); await reloadMeta(); renderClients();
}
function projectModal(cid, id) {
  const p = state.projects.find(x => x.id === id) || { client_id: cid, visit_slots: "11:00 AM,01:00 PM,04:00 PM,06:00 PM" };
  modal(`<h3 style="margin-top:0">${id ? "Edit" : "Add"} Project — ${esc(cName(cid))}</h3><div class="form-grid">
    ${fld("p_name", "Project name", p.name)}${fld("p_loc", "Location", p.location, "Ramol, Ahmedabad")}
    ${fld("p_conf", "Configuration", p.config, "2 & 3 BHK")}${fld("p_price", "Price range", p.price_range, "₹45 L – ₹75 L")}
    ${fld("p_amen", "Amenities", p.amenities, "Clubhouse, Gym, Garden", true)}
    ${fld("p_addr", "Site address", p.site_address, "", true)}
    ${fld("p_map", "Google Maps link", p.map_link)}${fld("p_broch", "Brochure PDF public link", p.brochure_url, "https://…/brochure.pdf")}
    ${fld("p_slots", "Visit time slots (comma)", p.visit_slots, "", true)}
    ${fld("p_forms", "Meta Lead Form IDs (comma) — kaunsa form kis project ka", p.fb_form_ids, "", true)}
    <div class="full"><label>"Project Details" WhatsApp reply (khali = auto banega)</label><textarea class="in" rows="5" id="p_det">${esc(p.details_text || "")}</textarea></div>
  </div><div class="row" style="justify-content:flex-end;margin-top:10px">${id ? `<button class="btn red sm" style="margin-right:auto" onclick="delItem('project','${id}')">Delete</button>` : ""}<button class="btn ghost" onclick="closeModal()">Cancel</button><button class="btn gold" onclick="saveProject('${cid}','${id || ""}')">Save</button></div>`);
}
async function saveProject(cid, id) {
  const v = k => $("#" + k).value.trim() || null;
  const project = { client_id: cid, name: v("p_name"), location: v("p_loc"), config: v("p_conf"), price_range: v("p_price"), amenities: v("p_amen"), site_address: v("p_addr"), map_link: v("p_map"), brochure_url: v("p_broch"), visit_slots: v("p_slots"), fb_form_ids: v("p_forms"), details_text: v("p_det") };
  if (!project.name) return toast("Name daalo"); if (id) project.id = id;
  await api("save_project", { project }); closeModal(); toast("Project saved"); await reloadMeta(); renderClients();
}
async function delItem(what, id) { if (!confirm("Pakka delete?")) return; await api("delete", { what, id }); closeModal(); await reloadMeta(); refresh() }
async function syncMeta(cid) { const r = await api("sync_meta", { client_id: cid }); toast(`${r.forms} forms check kiye · ${r.queued} nayi leads aa rahi hai`) }
async function reloadMeta() { const j = await api("bootstrap"); Object.assign(state, { clients: j.clients, projects: j.projects || [], team: j.team || [] }) }

/* ---------------- TEAM ---------------- */
function renderTeam() {
  destroyTeamTable();
  const rows = state.team.map(t => {
    const active = t.active !== false;
    const role = t.role === "admin" ? "Admin" : "Telecaller";
    const clients = t.client_ids?.length
      ? t.client_ids.map(cName).map(name => `<span class="team-client-tag">${esc(name)}</span>`).join("")
      : `<span class="team-client-tag">All clients</span>`;
    const openLeads = state.leads.filter(l => l.assigned_to === t.id && !["junk", "not_interested", "booked", "lost"].includes(l.status)).length;
    const initial = String(t.name || "?").trim().charAt(0).toUpperCase();
    return `<tr>
      <td><div class="team-member-cell"><span class="team-avatar" aria-hidden="true">${esc(initial)}</span><span class="team-member-details"><b>${esc(t.name)}</b><span class="team-member-meta">${active ? "Team member" : "Inactive"}</span></span></div></td>
      <td>${esc(t.phone || "—")}</td>
      <td><span class="team-role ${t.role === "admin" ? "team-role-admin" : "team-role-telecaller"}">${esc(role)}</span></td>
      <td><div class="team-client-tags">${clients}</div></td>
      <td data-order="${openLeads}"><span class="team-open-count">${openLeads || "—"}</span></td>
      <td><span class="team-status ${active ? "team-status-active" : "team-status-inactive"}">${active ? "Active" : "Inactive"}</span></td>
      <td><button type="button" class="btn ghost sm team-edit-button" onclick="teamModal('${t.id}')" aria-label="Edit ${esc(t.name)}"><i class="fa-solid fa-pen" aria-hidden="true"></i><span>Edit</span></button></td>
    </tr>`;
  }).join("");
  $("#view").innerHTML = `<div class="team-page-header">
    <div><h2>Team members</h2><p>Manage member roles, client access, and lead workload.</p></div>
    <button type="button" class="btn gold sm team-add-button" onclick="teamModal()"><i class="fa-solid fa-user-plus" aria-hidden="true"></i><span>Add member</span></button>
  </div>
  <div class="card team-table-card">
    <table id="teamTable" class="team-table">
      <thead><tr><th>Name</th><th>Phone</th><th>Role</th><th>Client access</th><th>Open leads</th><th>Status</th><th>Actions</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`;
  teamDataTable = new DataTable("#teamTable", {
    autoWidth: false,
    pageLength: 10,
    lengthMenu: [[5, 10, 25, 50], [5, 10, 25, 50]],
    order: [[0, "asc"]],
    pagingType: "simple_numbers",
    scrollX: true,
    columnDefs: [{ targets: 6, orderable: false, searchable: false }],
    language: {
      search: "Search members:",
      searchPlaceholder: "Name, phone, role...",
      lengthMenu: "Show _MENU_ members",
      info: "Showing _START_ to _END_ of _TOTAL_ members",
      infoEmpty: "No team members to show",
      infoFiltered: "(filtered from _MAX_ total members)",
      zeroRecords: "No members match your search",
      emptyTable: "No team members yet. Add a member to get started."
    }
  });
}
function teamModal(id) {
  const t = state.team.find(x => x.id === id) || { role: "telecaller", client_ids: [], active: true };
  const clients = state.clients.length
    ? state.clients.map(c => `<label class="team-client-option"><input type="checkbox" class="t_c" value="${esc(c.id)}" ${t.client_ids?.includes(c.id) ? "checked" : ""}><span>${esc(c.name)}</span></label>`).join("")
    : `<p class="team-no-clients">Add a client before assigning client-specific access.</p>`;
  modal(`<section class="team-modal" aria-labelledby="teamModalTitle">
    <header class="team-modal-header">
      <span class="team-modal-icon" aria-hidden="true"><i class="fa-solid ${id ? "fa-user-pen" : "fa-user-plus"}"></i></span>
      <div class="team-modal-heading"><span class="team-modal-eyebrow">TEAM MANAGEMENT</span><h2 id="teamModalTitle">${id ? "Edit" : "Add"} team member</h2><p>${id ? "Update this member's profile and access." : "Add a team member and set their workspace access."}</p></div>
      <button type="button" class="team-modal-close" aria-label="Close dialog" onclick="closeModal()"><i class="fa-solid fa-xmark" aria-hidden="true"></i></button>
    </header>
    <form class="team-modal-form" onsubmit="event.preventDefault();saveTeam('${id || ""}')">
      <div class="team-form-grid">
        ${fld("t_name", "Full name", t.name, "Enter member name")}
        ${fld("t_phone", "Phone number", t.phone, "Enter phone number", false, "tel")}
        <div class="team-field"><label for="t_role">Role</label><select class="in" id="t_role"><option value="telecaller" ${t.role === "telecaller" ? "selected" : ""}>Telecaller</option><option value="admin" ${t.role === "admin" ? "selected" : ""}>Admin</option></select></div>
        <div class="team-field"><label for="t_pin">${id ? "New PIN (optional)" : "Login PIN"}</label><input class="in" id="t_pin" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password" placeholder="${id ? "Leave blank to keep current PIN" : "Enter 4-6 digit PIN"}" aria-describedby="teamPinHint"><small id="teamPinHint">${id ? "Leave blank to keep the current PIN." : "Use a 4-6 digit PIN for sign-in."}</small></div>
        <div class="team-field"><label for="t_active">Account status</label><select class="in" id="t_active"><option value="true" ${t.active !== false ? "selected" : ""}>Active</option><option value="false" ${t.active === false ? "selected" : ""}>Inactive</option></select></div>
      </div>
      <fieldset class="team-client-fieldset">
        <legend>Client access</legend>
        <p>Select specific clients, or leave all unchecked to allow access to all clients.</p>
        <div class="team-client-list">${clients}</div>
      </fieldset>
      <footer class="team-modal-footer">
        ${id ? `<button type="button" class="btn red sm" onclick="delItem('team','${id}')"><i class="fa-solid fa-trash" aria-hidden="true"></i><span>Delete member</span></button>` : ""}
        <div class="team-modal-actions">
          <button type="button" class="btn ghost" onclick="closeModal()">Cancel</button>
          <button type="submit" class="btn gold"><i class="fa-solid fa-check" aria-hidden="true"></i><span>${id ? "Save changes" : "Add member"}</span></button>
        </div>
      </footer>
    </form>
  </section>`);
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
