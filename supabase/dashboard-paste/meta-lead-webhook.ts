// ===== meta-lead-webhook — Supabase dashboard me poora paste karo =====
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
//  META LEAD ADS WEBHOOK
//  Facebook/Instagram lead form bharte hi → yahan aata hai →
//  lead CRM me save → telecaller assign → WhatsApp welcome + brochure → Meta ko "Lead" event
// =====================================================================

const VERIFY_TOKEN = Deno.env.get("META_VERIFY_TOKEN") ?? "lavista_verify_123";
const APP_SECRET = Deno.env.get("META_APP_SECRET") ?? "";

async function validSignature(raw: string, header: string | null) {
  if (!APP_SECRET) return true; // secret set nahi hai to skip (production me set karna)
  if (!header) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(APP_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(raw));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return header === `sha256=${hex}`;
}

// Form ke field_data ko simple object me badlo
function parseFields(field_data: { name: string; values: string[] }[] = []) {
  const f: Record<string, string> = {};
  for (const x of field_data) f[x.name.toLowerCase()] = (x.values ?? []).join(", ");
  const pick = (...keys: string[]) => {
    for (const k of Object.keys(f)) if (keys.some((key) => k.includes(key))) return f[k];
    return null;
  };
  return {
    all: f,
    name: pick("full_name", "name"),
    phone: pick("phone", "mobile", "whatsapp", "contact"),
    email: pick("email"),
    city: pick("city", "location", "area"),
    budget: pick("budget", "price"),
  };
}

// Sabse kam open leads wale telecaller ko assign (round-robin type)
async function pickTelecaller(client_id: string) {
  const { data: team } = await db.from("lc_team").select("id,name,client_ids").eq("role", "telecaller").eq("active", true);
  const eligible = (team ?? []).filter((t: any) => !t.client_ids?.length || t.client_ids.includes(client_id));
  if (!eligible.length) return null;
  let best: any = null, bestCount = Infinity;
  for (const t of eligible) {
    const { count } = await db.from("lc_leads").select("id", { count: "exact", head: true })
      .eq("assigned_to", t.id).in("status", ["new", "wa_sent", "wa_engaged", "visit_scheduled", "contacted", "interested"]);
    if ((count ?? 0) < bestCount) { best = t; bestCount = count ?? 0; }
  }
  return best;
}

export async function processLead(leadgen_id: string, page_id: string, form_id?: string) {
  const { data: client } = await db.from("lc_clients").select("*").eq("fb_page_id", page_id).eq("active", true).maybeSingle();
  if (!client) { console.log("No client for page", page_id); return; }

  // Duplicate check
  const { data: exists } = await db.from("lc_leads").select("id").eq("meta_lead_id", leadgen_id).maybeSingle();
  if (exists) return;

  // Meta se lead details lao
  const r = await fetch(`${GRAPH}/${leadgen_id}?fields=id,created_time,field_data,ad_id,ad_name,campaign_name,form_id,platform&access_token=${client.fb_page_token}`);
  const lead = await r.json();
  if (!r.ok) { console.log("Lead fetch failed", lead); return; }

  const f = parseFields(lead.field_data);
  const phone = normPhone(f.phone);
  const fid = lead.form_id ?? form_id ?? null;

  // Form → Project mapping
  const { data: projects } = await db.from("lc_projects").select("*").eq("client_id", client.id).eq("active", true);
  const project = (projects ?? []).find((p: any) => fid && (p.fb_form_ids ?? "").split(",").map((s: string) => s.trim()).includes(fid))
    ?? (projects ?? [])[0] ?? null;

  const tc = await pickTelecaller(client.id);

  const { data: saved, error } = await db.from("lc_leads").insert({
    client_id: client.id,
    project_id: project?.id ?? null,
    meta_lead_id: lead.id,
    form_id: fid,
    ad_id: lead.ad_id ?? null,
    ad_name: lead.ad_name ?? null,
    campaign_name: lead.campaign_name ?? null,
    source: "meta",
    name: f.name,
    phone,
    email: f.email,
    city: f.city,
    budget: f.budget,
    extra: { ...f.all, platform: lead.platform ?? null },
    assigned_to: tc?.id ?? null,
    meta_created_at: lead.created_time ?? new Date().toISOString(),
  }).select().single();
  if (error) { console.log("insert error", error); return; }

  await logActivity(saved.id, "System", "status", `Nayi lead aayi (${lead.platform ?? "meta"}) — ${project?.name ?? client.name}${tc ? " · assigned: " + tc.name : ""}`);

  // 1) Meta ko raw "Lead" event (funnel ki shuruaat)
  await sendCapi(saved, client, "new");

  // 2) WhatsApp welcome template (brochure + buttons)
  if (phone && client.wa_phone_number_id && client.wa_token) {
    const components: any[] = [];
    if (project?.brochure_url) {
      components.push({ type: "header", parameters: [{ type: "document", document: { link: project.brochure_url, filename: `${project.name} Brochure.pdf` } }] });
    }
    components.push({ type: "body", parameters: [
      { type: "text", text: (f.name ?? "Sir/Ma'am").split(" ")[0] },
      { type: "text", text: project?.name ?? client.name },
    ] });
    ["DETAILS", "VISIT", "CALLBACK"].forEach((p, i) =>
      components.push({ type: "button", sub_type: "quick_reply", index: String(i), parameters: [{ type: "payload", payload: p }] }));

    const { ok } = await waSend(client, phone, {
      type: "template",
      template: { name: client.wa_template_welcome, language: { code: client.wa_template_lang ?? "en" }, components },
    }, saved.id, `[Template ${client.wa_template_welcome}] Welcome + brochure — ${project?.name ?? ""}`);

    if (ok) {
      await db.from("lc_leads").update({ status: "wa_sent" }).eq("id", saved.id);
      await logActivity(saved.id, "WhatsApp Bot", "wa", "Welcome message + brochure WhatsApp pe bheja");
    } else {
      await logActivity(saved.id, "WhatsApp Bot", "wa", "⚠️ WhatsApp send fail — telecaller direct call kare");
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);

  // Webhook verification (Meta App setup ke time ek baar)
  if (req.method === "GET") {
    if (url.searchParams.get("hub.verify_token") === VERIFY_TOKEN)
      return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
    return new Response("forbidden", { status: 403 });
  }

  const raw = await req.text();
  if (!(await validSignature(raw, req.headers.get("x-hub-signature-256")))) return new Response("bad sig", { status: 401 });

  const body = JSON.parse(raw || "{}");
  const jobs: Promise<void>[] = [];
  for (const entry of body.entry ?? []) {
    for (const ch of entry.changes ?? []) {
      if (ch.field === "leadgen" && ch.value?.leadgen_id) {
        jobs.push(processLead(String(ch.value.leadgen_id), String(ch.value.page_id ?? entry.id), ch.value.form_id ? String(ch.value.form_id) : undefined)
          .catch((e) => console.log("processLead error", e)));
      }
    }
  }
  // Meta ko jaldi 200 chahiye — kaam background me
  // @ts-ignore EdgeRuntime is available on Supabase
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(Promise.all(jobs)); else await Promise.all(jobs);
  return json({ received: true });
});
