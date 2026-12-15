// ===== whatsapp-webhook — Supabase dashboard me poora paste karo =====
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
//  WHATSAPP BOT WEBHOOK  (WhatsApp Cloud API)
//  Client ka reply aate hi: Project Details / Brochure / Site Visit booking / Call-back
// =====================================================================

const VERIFY_TOKEN = Deno.env.get("META_VERIFY_TOKEN") ?? "lavista_verify_123";

const MENU = [
  { id: "VISIT", title: "📅 Site Visit Book" },
  { id: "DETAILS", title: "🏠 Project Details" },
  { id: "CALLBACK", title: "📞 Call Me" },
];

function detailsText(p: any, c: any) {
  if (p?.details_text) return p.details_text;
  return [
    `🏢 *${p?.name ?? c.name}*`,
    p?.location ? `📍 ${p.location}` : "",
    p?.config ? `🏠 ${p.config}` : "",
    p?.price_range ? `💰 ${p.price_range}` : "",
    p?.amenities ? `✨ ${p.amenities}` : "",
    p?.map_link ? `🗺️ Location: ${p.map_link}` : "",
    "",
    "Site visit book karne ke liye niche button dabaye 👇",
  ].filter(Boolean).join("\n");
}

async function setStatus(lead: any, client: any, status: string, by = "WhatsApp Bot") {
  if (lead.status === status) return;
  await db.from("lc_leads").update({ status }).eq("id", lead.id);
  await logActivity(lead.id, by, "status", `Status → ${status}`);
  await sendCapi({ ...lead, status }, client, status);
  lead.status = status;
}

async function handle(client: any, msg: any, contactName?: string) {
  const phone = normPhone(msg.from)!;

  // Lead dhundo (latest) — nahi mili to nayi WhatsApp lead banao
  let { data: lead } = await db.from("lc_leads").select("*").eq("client_id", client.id).eq("phone", phone)
    .order("created_at", { ascending: false }).limit(1).maybeSingle();
  if (!lead) {
    const { data: p } = await db.from("lc_projects").select("id").eq("client_id", client.id).eq("active", true).limit(1).maybeSingle();
    const ins = await db.from("lc_leads").insert({ client_id: client.id, project_id: p?.id ?? null, source: "whatsapp", name: contactName ?? null, phone, status: "wa_engaged" }).select().single();
    lead = ins.data;
    await logActivity(lead.id, "System", "status", "Direct WhatsApp se nayi enquiry aayi");
  }
  const { data: project } = lead.project_id
    ? await db.from("lc_projects").select("*").eq("id", lead.project_id).maybeSingle()
    : { data: null };

  // Incoming text / button id nikaalo
  let text = "", action = "";
  if (msg.type === "text") text = msg.text?.body ?? "";
  else if (msg.type === "button") { action = msg.button?.payload ?? ""; text = msg.button?.text ?? action; }
  else if (msg.type === "interactive") {
    const r = msg.interactive?.button_reply ?? msg.interactive?.list_reply;
    action = r?.id ?? ""; text = r?.title ?? action;
  } else text = `[${msg.type}]`;

  await db.from("lc_wa_messages").insert({ lead_id: lead.id, client_id: client.id, direction: "in", wa_msg_id: msg.id, body: text, msg_type: msg.type });

  if (["new", "wa_sent"].includes(lead.status)) await setStatus(lead, client, "wa_engaged");

  // Free text → intent
  if (!action) {
    const t = text.toLowerCase();
    if (/visit|site|dekhna|aana|milna|book/.test(t)) action = "VISIT";
    else if (/price|rate|detail|kitna|size|bhk|location|amenit/.test(t)) action = "DETAILS";
    else if (/brochure|pdf|catalog/.test(t)) action = "BROCHURE";
    else if (/call|phone|baat/.test(t)) action = "CALLBACK";
    else if (/not interested|nahi chahiye|stop|no need/.test(t)) action = "STOP";
  }

  const name = (lead.name ?? "").split(" ")[0] || "Sir/Ma'am";

  if (action === "DETAILS") {
    await waText(client, phone, detailsText(project, client), lead.id);
    await waButtons(client, phone, "Aage kya karna chahenge?", [MENU[0], { id: "BROCHURE", title: "📄 Brochure" }, MENU[2]], lead.id);
    await logActivity(lead.id, "WhatsApp Bot", "wa", "Project details bheje");
  } else if (action === "BROCHURE") {
    if (project?.brochure_url) await waDocument(client, phone, project.brochure_url, `${project.name} Brochure.pdf`, `${project.name} — Brochure`, lead.id);
    else await waText(client, phone, "Brochure jald hi share karenge 🙏", lead.id);
    await waButtons(client, phone, "Site visit plan karein?", [MENU[0], MENU[2]], lead.id);
  } else if (action === "VISIT") {
    await db.from("lc_wa_sessions").upsert({ phone, client_id: client.id, lead_id: lead.id, step: "pick_date", data: {}, updated_at: new Date().toISOString() });
    await waList(client, phone, `${name}, site visit ke liye date select karein 👇`, "Date Chune", nextDays(7), lead.id);
  } else if (action.startsWith("date_")) {
    const date = action.slice(5);
    const slots = (project?.visit_slots ?? "11:00 AM,01:00 PM,04:00 PM,06:00 PM").split(",").map((s: string) => s.trim()).filter(Boolean);
    await db.from("lc_wa_sessions").upsert({ phone, client_id: client.id, lead_id: lead.id, step: "pick_time", data: { date }, updated_at: new Date().toISOString() });
    await waList(client, phone, `📅 ${date} — time slot select karein`, "Time Chune", slots.map((s: string) => ({ id: `time_${date}_${s}`, title: s })), lead.id);
  } else if (action.startsWith("time_")) {
    const [, date, ...rest] = action.split("_");
    const time = rest.join("_");
    // Purani scheduled visit ho to reschedule mark karo
    await db.from("lc_site_visits").update({ status: "rescheduled" }).eq("lead_id", lead.id).eq("status", "scheduled");
    await db.from("lc_site_visits").insert({ lead_id: lead.id, client_id: client.id, project_id: project?.id ?? null, visit_date: date, visit_time: time, booked_via: "whatsapp" });
    await db.from("lc_wa_sessions").delete().eq("phone", phone);
    await setStatus(lead, client, "visit_scheduled");
    await db.from("lc_leads").update({ next_followup: new Date(`${date}T09:00:00+05:30`).toISOString() }).eq("id", lead.id);
    await waText(client, phone,
      `✅ *Site Visit Confirmed!*\n\n🏢 ${project?.name ?? client.name}\n📅 ${date}  ⏰ ${time}\n${project?.site_address ? "📍 " + project.site_address + "\n" : ""}${project?.map_link ? "🗺️ " + project.map_link + "\n" : ""}\nHamari team aapko visit se pehle call karke confirm karegi. Thank you ${name}! 🙏`, lead.id);
    await logActivity(lead.id, "WhatsApp Bot", "visit", `Site visit book: ${date} ${time}`);
  } else if (action === "CALLBACK") {
    await db.from("lc_leads").update({ next_followup: new Date().toISOString() }).eq("id", lead.id);
    await waText(client, phone, `Sure ${name}! 📞 Hamare property advisor aapko thodi der me call karenge.`, lead.id);
    await logActivity(lead.id, "WhatsApp Bot", "call", "🔥 Client ne CALL BACK maanga — turant call karo");
  } else if (action === "STOP") {
    await db.from("lc_leads").update({ wa_opt_in: false }).eq("id", lead.id);
    await setStatus(lead, client, "not_interested");
    await waText(client, phone, "Koi baat nahi 🙏 Future me zarurat ho to yahi message kar dijiye.", lead.id);
  } else {
    // Samajh nahi aaya → menu + telecaller ko flag
    await waButtons(client, phone, `Thank you ${name}! 🙏 Aap kya jaanna chahenge?`, MENU, lead.id);
    await logActivity(lead.id, "WhatsApp Bot", "wa", `Client ka message: "${text.slice(0, 120)}" — telecaller dekhe`);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  if (req.method === "GET") {
    if (url.searchParams.get("hub.verify_token") === VERIFY_TOKEN)
      return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200 });
    return new Response("forbidden", { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const jobs: Promise<unknown>[] = [];
  for (const entry of body.entry ?? []) {
    for (const ch of entry.changes ?? []) {
      const v = ch.value ?? {};
      const pnid = v.metadata?.phone_number_id;
      if (!pnid) continue;
      jobs.push((async () => {
        const { data: client } = await db.from("lc_clients").select("*").eq("wa_phone_number_id", pnid).maybeSingle();
        if (!client) return;
        // Delivery / read status
        for (const s of v.statuses ?? []) {
          await db.from("lc_wa_messages").update({ status: s.status }).eq("wa_msg_id", s.id);
        }
        const contactName = v.contacts?.[0]?.profile?.name;
        for (const m of v.messages ?? []) {
          try { await handle(client, m, contactName); } catch (e) { console.log("handle error", e); }
        }
      })());
    }
  }
  // @ts-ignore
  if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(Promise.all(jobs)); else await Promise.all(jobs);
  return json({ ok: true });
});
