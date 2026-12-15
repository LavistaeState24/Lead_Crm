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
