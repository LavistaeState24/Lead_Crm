// ===== crm-actions — Supabase dashboard me poora paste karo =====
// Shared helpers for Lavista Lead CRM edge functions
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";

export const GRAPH = `https://graph.facebook.com/${Deno.env.get("GRAPH_VERSION") ?? "v23.0"}`;

export const db = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-crm-token",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { ...cors, "Content-Type": "application/json" } });

// ---------- Phone normalisation (India default) ----------
export function normPhone(p?: string | null): string | null {
  if (!p) return null;
  let d = String(p).replace(/\D/g, "");
  if (d.startsWith("0")) d = d.replace(/^0+/, "");
  if (d.length === 10) d = "91" + d;
  return d.length >= 11 ? d : null;
}

// ---------- SHA-256 (CAPI ke liye PII hash) ----------
export async function sha256(v: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(v.trim().toLowerCase()));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function logActivity(lead_id: string, by_name: string, type: string, text: string) {
  await db.from("lc_activities").insert({ lead_id, by_name, type, text });
}

// ---------- WhatsApp Cloud API send ----------
export async function waSend(client: any, to: string, payload: Record<string, unknown>, lead_id?: string, bodyForLog?: string) {
  const res = await fetch(`${GRAPH}/${client.wa_phone_number_id}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${client.wa_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ messaging_product: "whatsapp", to, ...payload }),
  });
  const out = await res.json().catch(() => ({}));
  const ok = res.ok;
  await db.from("lc_wa_messages").insert({
    lead_id: lead_id ?? null,
    client_id: client.id,
    direction: "out",
    wa_msg_id: out?.messages?.[0]?.id ?? null,
    body: bodyForLog ?? JSON.stringify(payload).slice(0, 500),
    msg_type: String(payload.type ?? "text"),
    status: ok ? "sent" : "failed: " + (out?.error?.message ?? res.status),
  });
  return { ok, out };
}

export const waText = (client: any, to: string, text: string, lead_id?: string) =>
  waSend(client, to, { type: "text", text: { body: text, preview_url: true } }, lead_id, text);

export const waButtons = (client: any, to: string, text: string, buttons: { id: string; title: string }[], lead_id?: string) =>
  waSend(client, to, {
    type: "interactive",
    interactive: {
      type: "button",
      body: { text },
      action: { buttons: buttons.slice(0, 3).map((b) => ({ type: "reply", reply: { id: b.id, title: b.title.slice(0, 20) } })) },
    },
  }, lead_id, text + "  [" + buttons.map((b) => b.title).join(" | ") + "]");

export const waList = (client: any, to: string, text: string, btnLabel: string, rows: { id: string; title: string; description?: string }[], lead_id?: string) =>
  waSend(client, to, {
    type: "interactive",
    interactive: {
      type: "list",
      body: { text },
      action: { button: btnLabel.slice(0, 20), sections: [{ title: "Options", rows: rows.slice(0, 10).map((r) => ({ ...r, title: r.title.slice(0, 24) })) }] },
    },
  }, lead_id, text + "  [list: " + rows.map((r) => r.title).join(", ") + "]");

export const waDocument = (client: any, to: string, link: string, filename: string, caption: string, lead_id?: string) =>
  waSend(client, to, { type: "document", document: { link, filename, caption } }, lead_id, "📄 " + filename + " — " + caption);

// ---------- CAPI (Conversions API for CRM) ----------
// Lead ka CRM stage Meta ko bhejta hai → Meta "Conversion Leads" optimisation seekhta hai
// ki kaunse log junk hai aur kaunse genuine.
export const STAGE_EVENTS: Record<string, string> = {
  new: "Lead",                    // raw lead (sab leads) — Meta ko pura funnel dikhna chahiye
  wa_engaged: "wa_engaged",
  contacted: "contacted",
  interested: "qualified_lead",
  visit_scheduled: "visit_scheduled",
  visit_done: "site_visit_done",
  booked: "booking_done",
  junk: "junk_lead",
  not_interested: "not_interested",
};

export async function sendCapi(lead: any, client: any, stage: string) {
  const event_name = STAGE_EVENTS[stage];
  if (!event_name) return { skipped: true };
  if (!client?.meta_dataset_id || !client?.meta_capi_token || !lead?.meta_lead_id) {
    await db.from("lc_capi_log").insert({ lead_id: lead.id, event_name, ok: false, response: "missing dataset/token/meta_lead_id" });
    return { skipped: true };
  }
  const user_data: Record<string, unknown> = { lead_id: Number(lead.meta_lead_id) };
  if (lead.phone) user_data.ph = [await sha256(lead.phone)];
  if (lead.email) user_data.em = [await sha256(lead.email)];

  // event_time lead banne ke BAAD ka hona chahiye aur 7 din se purana nahi
  const created = lead.meta_created_at ? new Date(lead.meta_created_at).getTime() / 1000 : 0;
  const now = Math.floor(Date.now() / 1000);
  const event_time = Math.max(now, Math.floor(created) + 1);

  const body = {
    data: [{
      event_name,
      event_time,
      action_source: "system_generated",
      user_data,
      custom_data: { event_source: "crm", lead_event_source: "Lavista CRM" },
    }],
  };
  const res = await fetch(`${GRAPH}/${client.meta_dataset_id}/events?access_token=${client.meta_capi_token}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const txt = await res.text();
  await db.from("lc_capi_log").insert({ lead_id: lead.id, event_name, ok: res.ok, response: txt.slice(0, 500) });
  if (res.ok) await logActivity(lead.id, "System", "capi", `Meta ko event bheja: ${event_name}`);
  return { ok: res.ok, response: txt };
}

// ---------- Visit date options (next 7 days) ----------
export function nextDays(n = 7) {
  const out: { id: string; title: string }[] = [];
  const d = new Date(Date.now() + 5.5 * 3600 * 1000); // IST
  for (let i = 1; i <= n; i++) {
    const x = new Date(d.getTime() + i * 86400000);
    const iso = x.toISOString().slice(0, 10);
    const label = x.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
    out.push({ id: "date_" + iso, title: label });
  }
  return out;
}

// ================= FUNCTION CODE =================
// =====================================================================
//  CRM ACTIONS API  — frontend (admin + telecaller) sirf isi se baat karta hai
//  PIN login → signed token → har request me x-crm-token header
// =====================================================================

const SECRET = Deno.env.get("CRM_SECRET") ?? "change-this-secret";
const enc = new TextEncoder();

async function hmac(s: string) {
  const key = await crypto.subtle.importKey("raw", enc.encode(SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(s));
  return btoa(String.fromCharCode(...new Uint8Array(sig))).replace(/[+/=]/g, "");
}
async function makeToken(u: any) {
  const payload = btoa(JSON.stringify({ id: u.id, role: u.role, name: u.name, cids: u.client_ids ?? [], exp: Date.now() + 12 * 3600e3 }));
  return payload + "." + (await hmac(payload));
}
async function readToken(t: string | null) {
  if (!t) return null;
  const [p, s] = t.split(".");
  if (!p || s !== (await hmac(p))) return null;
  const u = JSON.parse(atob(p));
  return u.exp > Date.now() ? u : null;
}

const OPEN = ["new", "wa_sent", "wa_engaged", "visit_scheduled", "contacted", "interested"];
const mask = (s?: string) => (s ? s.slice(0, 6) + "…" + s.slice(-4) : "");

async function canSeeLead(u: any, lead: any) {
  if (u.role === "admin") return true;
  if (u.cids?.length && !u.cids.includes(lead.client_id)) return false;
  return !lead.assigned_to || lead.assigned_to === u.id;
}

async function changeStatus(lead: any, status: string, by: string, extra: Record<string, unknown> = {}) {
  await db.from("lc_leads").update({ status, ...extra }).eq("id", lead.id);
  await logActivity(lead.id, by, "status", `Status: ${lead.status} → ${status}${extra.junk_reason ? " (" + extra.junk_reason + ")" : ""}`);
  const { data: client } = await db.from("lc_clients").select("*").eq("id", lead.client_id).single();
  return await sendCapi({ ...lead, status }, client, status);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const b = await req.json();
    const a = b.action as string;

    // ---------------- LOGIN ----------------
    if (a === "login") {
      const { data: u } = await db.from("lc_team").select("*").eq("pin", String(b.pin ?? "")).eq("active", true).maybeSingle();
      if (!u) return json({ error: "Galat PIN" }, 401);
      return json({ token: await makeToken(u), user: { id: u.id, name: u.name, role: u.role } });
    }

    const tokenUser = await readToken(req.headers.get("x-crm-token"));
    if (!tokenUser) return json({ error: "Login expired" }, 401);
    const { data: member, error: memberError } = await db.from("lc_team")
      .select("id,name,role,client_ids,active").eq("id", tokenUser.id).maybeSingle();
    if (memberError) throw memberError;
    if (!member?.active) return json({ error: "Login expired" }, 401);
    const u = { id: member.id, name: member.name, role: member.role, cids: member.client_ids ?? [] };
    const isAdmin = u.role === "admin";
    const adminOnly = () => { if (!isAdmin) throw new Error("Sirf admin ye kar sakta hai"); };

    switch (a) {
      // ---------------- BOOTSTRAP ----------------
      case "bootstrap": {
        let cq = db.from("lc_clients").select("*").order("name");
        if (!isAdmin && u.cids?.length) cq = cq.in("id", u.cids);
        const { data: clients } = await cq;
        const { data: projects } = await db.from("lc_projects").select("*").order("name");
        const { data: team } = await db.from("lc_team").select("id,name,phone,role,client_ids,active").order("name");
        return json({
          me: u,
          clients: (clients ?? []).map((c: any) => ({ ...c, fb_page_token: mask(c.fb_page_token), meta_capi_token: mask(c.meta_capi_token), wa_token: mask(c.wa_token) })),
          projects, team,
        });
      }

      // ---------------- LEADS ----------------
      case "leads": {
        let q = db.from("lc_leads").select("*").order("created_at", { ascending: false }).limit(b.limit ?? 1000);
        if (b.client_id) q = q.eq("client_id", b.client_id);
        if (b.status) q = q.eq("status", b.status);
        if (b.from) q = q.gte("created_at", b.from);
        if (b.to) q = q.lte("created_at", b.to);
        if (!isAdmin) {
          if (u.cids?.length) q = q.in("client_id", u.cids);
          q = q.or(`assigned_to.eq.${u.id},assigned_to.is.null`);
        }
        const { data, error } = await q;
        if (error) throw error;
        return json({ leads: data });
      }

      case "lead_detail": {
        const { data: lead } = await db.from("lc_leads").select("*").eq("id", b.id).single();
        if (!(await canSeeLead(u, lead))) return json({ error: "Access nahi" }, 403);
        const [act, wa, visits, capi] = await Promise.all([
          db.from("lc_activities").select("*").eq("lead_id", b.id).order("created_at", { ascending: false }),
          db.from("lc_wa_messages").select("*").eq("lead_id", b.id).order("created_at"),
          db.from("lc_site_visits").select("*").eq("lead_id", b.id).order("visit_date", { ascending: false }),
          db.from("lc_capi_log").select("*").eq("lead_id", b.id).order("created_at", { ascending: false }),
        ]);
        return json({ lead, activities: act.data, messages: wa.data, visits: visits.data, capi: capi.data });
      }

      case "update_lead": {
        const { data: lead } = await db.from("lc_leads").select("*").eq("id", b.id).single();
        if (!(await canSeeLead(u, lead))) return json({ error: "Access nahi" }, 403);
        const patch: Record<string, unknown> = {};
        for (const k of ["notes", "next_followup", "project_id", "name", "email", "city", "budget"]) if (k in b) patch[k] = b[k];
        if ("assigned_to" in b && isAdmin) patch.assigned_to = b.assigned_to || null;
        if (Object.keys(patch).length) await db.from("lc_leads").update(patch).eq("id", b.id);
        if (patch.assigned_to !== undefined) await logActivity(b.id, u.name, "note", "Lead re-assign kiya");
        let capi = null;
        if (b.status && b.status !== lead.status) {
          if (b.status === "junk" && !b.junk_reason) return json({ error: "Junk reason select karo" }, 400);
          capi = await changeStatus(lead, b.status, u.name, b.status === "junk" ? { junk_reason: b.junk_reason } : {});
        }
        return json({ ok: true, capi });
      }

      case "bulk_status": {
        // Excel jaisa: multiple leads ek saath junk / not interested
        const { data: leads } = await db.from("lc_leads").select("*").in("id", b.ids ?? []);
        let n = 0;
        for (const l of leads ?? []) {
          if (!(await canSeeLead(u, l)) || l.status === b.status) continue;
          await changeStatus(l, b.status, u.name, b.status === "junk" ? { junk_reason: b.junk_reason ?? "Bulk junk" } : {});
          n++;
        }
        return json({ ok: true, updated: n });
      }

      case "log_call": {
        const { data: lead } = await db.from("lc_leads").select("*").eq("id", b.id).single();
        if (!(await canSeeLead(u, lead))) return json({ error: "Access nahi" }, 403);
        await logActivity(b.id, u.name, "call", `📞 ${b.outcome}${b.note ? " — " + b.note : ""}`);
        if (["new", "wa_sent", "wa_engaged"].includes(lead.status) && b.outcome !== "Not reachable" && b.outcome !== "Busy / Call back")
          await changeStatus(lead, "contacted", u.name);
        if (b.next_followup) await db.from("lc_leads").update({ next_followup: b.next_followup }).eq("id", b.id);
        if (!lead.assigned_to) await db.from("lc_leads").update({ assigned_to: u.id }).eq("id", b.id);
        return json({ ok: true });
      }

      case "add_note": {
        await logActivity(b.id, u.name, "note", b.text);
        return json({ ok: true });
      }

      case "add_lead": {
        const phone = normPhone(b.phone);
        const { data, error } = await db.from("lc_leads").insert({
          client_id: b.client_id, project_id: b.project_id || null, source: b.source || "manual",
          name: b.name, phone, email: b.email || null, city: b.city || null, budget: b.budget || null,
          assigned_to: isAdmin ? (b.assigned_to || null) : u.id, notes: b.notes || null,
        }).select().single();
        if (error) throw error;
        await logActivity(data.id, u.name, "status", "Manual lead add ki");
        return json({ lead: data });
      }

      // ---------------- WHATSAPP from CRM ----------------
      case "send_wa": {
        const { data: lead } = await db.from("lc_leads").select("*").eq("id", b.id).single();
        if (!(await canSeeLead(u, lead))) return json({ error: "Access nahi" }, 403);
        const { data: client } = await db.from("lc_clients").select("*").eq("id", lead.client_id).single();
        const { data: project } = lead.project_id ? await db.from("lc_projects").select("*").eq("id", lead.project_id).maybeSingle() : { data: null };
        if (!lead.phone) return json({ error: "Phone number nahi hai" }, 400);
        let r;
        if (b.kind === "brochure") {
          if (!project?.brochure_url) return json({ error: "Project me brochure URL nahi hai" }, 400);
          r = await waDocument(client, lead.phone, project.brochure_url, `${project.name} Brochure.pdf`, `${project.name} — Brochure`, lead.id);
        } else if (b.kind === "template") {
          r = await waSend(client, lead.phone, {
            type: "template",
            template: { name: b.template || client.wa_template_welcome, language: { code: client.wa_template_lang ?? "en" },
              components: [
                ...(project?.brochure_url ? [{ type: "header", parameters: [{ type: "document", document: { link: project.brochure_url, filename: `${project.name} Brochure.pdf` } }] }] : []),
                { type: "body", parameters: [{ type: "text", text: (lead.name ?? "Sir").split(" ")[0] }, { type: "text", text: project?.name ?? client.name }] },
              ] },
          }, lead.id, `[Template resend] ${client.wa_template_welcome}`);
        } else {
          r = await waText(client, lead.phone, b.text, lead.id);
        }
        await logActivity(lead.id, u.name, "wa", r.ok ? `WhatsApp bheja (${b.kind ?? "text"})` : "⚠️ WhatsApp fail: " + (r.out?.error?.message ?? ""));
        return json({ ok: r.ok, error: r.ok ? null : (r.out?.error?.message ?? "WhatsApp error (24 ghante ki window band ho to template bhejo)") });
      }

      // ---------------- SITE VISITS ----------------
      case "visits": {
        let q = db.from("lc_site_visits").select("*, lc_leads(name,phone,assigned_to,status)").order("visit_date").order("visit_time");
        if (b.from) q = q.gte("visit_date", b.from);
        if (b.to) q = q.lte("visit_date", b.to);
        if (b.client_id) q = q.eq("client_id", b.client_id);
        if (!isAdmin && u.cids?.length) q = q.in("client_id", u.cids);
        const { data } = await q;
        return json({ visits: data });
      }
      case "add_visit": {
        const { data: lead } = await db.from("lc_leads").select("*").eq("id", b.lead_id).single();
        await db.from("lc_site_visits").update({ status: "rescheduled" }).eq("lead_id", lead.id).eq("status", "scheduled");
        await db.from("lc_site_visits").insert({ lead_id: lead.id, client_id: lead.client_id, project_id: lead.project_id, visit_date: b.visit_date, visit_time: b.visit_time, booked_via: "telecaller", notes: b.notes ?? null });
        await logActivity(lead.id, u.name, "visit", `Site visit fix: ${b.visit_date} ${b.visit_time}`);
        if (lead.status !== "visit_scheduled") await changeStatus(lead, "visit_scheduled", u.name);
        if (b.notify && lead.phone) {
          const { data: client } = await db.from("lc_clients").select("*").eq("id", lead.client_id).single();
          const { data: p } = lead.project_id ? await db.from("lc_projects").select("*").eq("id", lead.project_id).maybeSingle() : { data: null };
          await waText(client, lead.phone, `✅ Site visit confirmed\n🏢 ${p?.name ?? client.name}\n📅 ${b.visit_date} ⏰ ${b.visit_time}${p?.map_link ? "\n🗺️ " + p.map_link : ""}`, lead.id);
        }
        return json({ ok: true });
      }
      case "update_visit": {
        const { data: v } = await db.from("lc_site_visits").select("*").eq("id", b.id).single();
        await db.from("lc_site_visits").update({ status: b.status, notes: b.notes ?? v.notes }).eq("id", b.id);
        const { data: lead } = await db.from("lc_leads").select("*").eq("id", v.lead_id).single();
        await logActivity(lead.id, u.name, "visit", `Visit ${v.visit_date}: ${b.status}`);
        if (b.status === "done" && !["visit_done", "booked"].includes(lead.status)) await changeStatus(lead, "visit_done", u.name);
        return json({ ok: true });
      }

      // ---------------- ADMIN SETTINGS ----------------
      case "save_client": {
        adminOnly();
        const c = { ...b.client };
        for (const k of ["fb_page_token", "meta_capi_token", "wa_token"]) if (!c[k] || String(c[k]).includes("…")) delete c[k]; // masked = unchanged
        const { data, error } = c.id
          ? await db.from("lc_clients").update(c).eq("id", c.id).select().single()
          : await db.from("lc_clients").insert(c).select().single();
        if (error) throw error;
        return json({ client: data });
      }
      case "save_project": {
        adminOnly();
        const p = { ...b.project };
        const { data, error } = p.id
          ? await db.from("lc_projects").update(p).eq("id", p.id).select().single()
          : await db.from("lc_projects").insert(p).select().single();
        if (error) throw error;
        return json({ project: data });
      }
      case "save_team": {
        adminOnly();
        const t = { ...b.member };
        if (!t.pin) delete t.pin;
        const { data, error } = t.id
          ? await db.from("lc_team").update(t).eq("id", t.id).select("id,name,phone,role,client_ids,active").single()
          : await db.from("lc_team").insert(t).select("id,name,phone,role,client_ids,active").single();
        if (error) throw error;
        return json({ member: data });
      }
      case "delete": {
        adminOnly();
        const table = ({ client: "lc_clients", project: "lc_projects", team: "lc_team", lead: "lc_leads" } as any)[b.what];
        if (!table) throw new Error("bad");
        await db.from(table).delete().eq("id", b.id);
        return json({ ok: true });
      }

      // ---------------- MANUAL META SYNC (webhook miss ho to) ----------------
      case "sync_meta": {
        adminOnly();
        const { data: client } = await db.from("lc_clients").select("*").eq("id", b.client_id).single();
        const { data: projects } = await db.from("lc_projects").select("fb_form_ids").eq("client_id", client.id);
        const forms = (projects ?? []).flatMap((p: any) => (p.fb_form_ids ?? "").split(",").map((s: string) => s.trim()).filter(Boolean));
        const G = `https://graph.facebook.com/${Deno.env.get("GRAPH_VERSION") ?? "v23.0"}`;
        let added = 0;
        const hook = `${Deno.env.get("SUPABASE_URL")}/functions/v1/meta-lead-webhook`;
        for (const fid of forms) {
          const r = await fetch(`${G}/${fid}/leads?fields=id,created_time&limit=50&access_token=${client.fb_page_token}`);
          const j = await r.json();
          for (const l of j.data ?? []) {
            const { data: ex } = await db.from("lc_leads").select("id").eq("meta_lead_id", l.id).maybeSingle();
            if (ex) continue;
            // webhook function ko hi fake event bhejke process karwao (same logic)
            const payload = JSON.stringify({ entry: [{ id: client.fb_page_id, changes: [{ field: "leadgen", value: { leadgen_id: l.id, page_id: client.fb_page_id, form_id: fid } }] }] });
            const headers: Record<string, string> = { "Content-Type": "application/json" };
            const appSecret = Deno.env.get("META_APP_SECRET");
            if (appSecret) {
              const k = await crypto.subtle.importKey("raw", enc.encode(appSecret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
              const sg = await crypto.subtle.sign("HMAC", k, enc.encode(payload));
              headers["x-hub-signature-256"] = "sha256=" + [...new Uint8Array(sg)].map((x) => x.toString(16).padStart(2, "0")).join("");
            }
            await fetch(hook, { method: "POST", headers, body: payload });
            added++;
          }
        }
        return json({ ok: true, queued: added, forms: forms.length });
      }

      default:
        return json({ error: "Unknown action " + a }, 400);
    }
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
