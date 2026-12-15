// =====================================================================
//  WHATSAPP BOT WEBHOOK  (WhatsApp Cloud API)
//  Client ka reply aate hi: Project Details / Brochure / Site Visit booking / Call-back
// =====================================================================
import { db, json, cors, normPhone, logActivity, waText, waButtons, waList, waDocument, sendCapi, nextDays } from "../_shared/lib.ts";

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
