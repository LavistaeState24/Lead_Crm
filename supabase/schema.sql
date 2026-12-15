-- =====================================================================
--  LAVISTA LEAD CRM  —  Multi-client Real Estate Lead Automation
--  Supabase SQL Editor me poora paste karke RUN karo (ek hi baar).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- 1. CLIENTS (har builder / developer = ek client) ----------
create table if not exists lc_clients (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,                 -- e.g. "Sanidhya Sky"
  builder_name       text,
  active             boolean default true,

  -- Meta Lead Ads
  fb_page_id         text unique,                   -- Facebook Page ID jiske lead forms hai
  fb_page_token      text,                          -- Page access token (leads read karne ke liye)
  meta_dataset_id    text,                          -- CRM dataset / Pixel ID (CAPI ke liye)
  meta_capi_token    text,                          -- System user token (CAPI events bhejne ke liye)

  -- WhatsApp Cloud API
  wa_phone_number_id text unique,                   -- WhatsApp Business phone number ID
  wa_token           text,                          -- Permanent system user token
  wa_template_welcome text default 'lead_welcome',  -- Approved template name
  wa_template_lang   text default 'en',

  created_at         timestamptz default now()
);

-- ---------- 2. PROJECTS (ek client ke multiple projects ho sakte hai) ----------
create table if not exists lc_projects (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid references lc_clients(id) on delete cascade,
  name           text not null,                     -- "Sanidhya Sky"
  location       text,                              -- "Ramol, Ahmedabad"
  config         text,                              -- "2 & 3 BHK"
  price_range    text,                              -- "₹45 L – ₹75 L"
  amenities      text,
  site_address   text,
  map_link       text,
  brochure_url   text,                              -- PUBLIC PDF link (Supabase storage / Drive direct link)
  details_text   text,                              -- WhatsApp pe "Project Details" button ka reply
  visit_slots    text default '11:00 AM,01:00 PM,04:00 PM,06:00 PM',
  fb_form_ids    text,                              -- comma-separated lead form IDs (optional, form→project mapping)
  active         boolean default true,
  created_at     timestamptz default now()
);

-- ---------- 3. TEAM (telecallers + admins) ----------
create table if not exists lc_team (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  phone       text,
  role        text default 'telecaller' check (role in ('admin','telecaller')),
  pin         text not null,                       -- 4-6 digit login PIN
  client_ids  uuid[] default '{}',                 -- kaunse clients ki leads dikhengi (empty = sab)
  active      boolean default true,
  created_at  timestamptz default now()
);

-- ---------- 4. LEADS ----------
create table if not exists lc_leads (
  id             uuid primary key default gen_random_uuid(),
  client_id      uuid references lc_clients(id) on delete cascade,
  project_id     uuid references lc_projects(id) on delete set null,
  meta_lead_id   text unique,                       -- Meta ka leadgen_id (CAPI ke liye MUST)
  form_id        text,
  ad_id          text,
  ad_name        text,
  campaign_name  text,
  source         text default 'meta',               -- meta / manual / whatsapp
  name           text,
  phone          text,
  email          text,
  city           text,
  budget         text,
  extra          jsonb default '{}',               -- form ke baaki sawaal-jawab
  status         text default 'new' check (status in
                   ('new','wa_sent','wa_engaged','visit_scheduled','contacted',
                    'interested','visit_done','booked','not_interested','junk','lost')),
  junk_reason    text,
  assigned_to    uuid references lc_team(id) on delete set null,
  next_followup  timestamptz,
  notes          text,
  wa_opt_in      boolean default true,
  meta_created_at timestamptz,
  created_at     timestamptz default now(),
  updated_at     timestamptz default now()
);
create index if not exists lc_leads_client_idx on lc_leads(client_id, created_at desc);
create index if not exists lc_leads_phone_idx  on lc_leads(phone);
create index if not exists lc_leads_status_idx on lc_leads(status);

-- ---------- 5. ACTIVITY LOG (calls, notes, status changes) ----------
create table if not exists lc_activities (
  id         bigserial primary key,
  lead_id    uuid references lc_leads(id) on delete cascade,
  by_name    text,                                  -- "System", "WhatsApp Bot", telecaller name
  type       text,                                  -- status / note / call / wa / visit / capi
  text       text,
  created_at timestamptz default now()
);
create index if not exists lc_act_lead_idx on lc_activities(lead_id, created_at desc);

-- ---------- 6. WHATSAPP MESSAGES ----------
create table if not exists lc_wa_messages (
  id          bigserial primary key,
  lead_id     uuid references lc_leads(id) on delete cascade,
  client_id   uuid references lc_clients(id) on delete cascade,
  direction   text check (direction in ('in','out')),
  wa_msg_id   text,
  body        text,
  msg_type    text,
  status      text,                                 -- sent / delivered / read / failed
  created_at  timestamptz default now()
);
create index if not exists lc_wa_lead_idx on lc_wa_messages(lead_id, created_at);

-- ---------- 7. SITE VISITS ----------
create table if not exists lc_site_visits (
  id          uuid primary key default gen_random_uuid(),
  lead_id     uuid references lc_leads(id) on delete cascade,
  client_id   uuid references lc_clients(id) on delete cascade,
  project_id  uuid references lc_projects(id) on delete set null,
  visit_date  date not null,
  visit_time  text,
  status      text default 'scheduled' check (status in ('scheduled','done','no_show','cancelled','rescheduled')),
  booked_via  text default 'whatsapp',              -- whatsapp / telecaller
  notes       text,
  created_at  timestamptz default now()
);
create index if not exists lc_visit_date_idx on lc_site_visits(visit_date);

-- ---------- 8. CAPI LOG (Meta ko kya bheja) ----------
create table if not exists lc_capi_log (
  id          bigserial primary key,
  lead_id     uuid references lc_leads(id) on delete cascade,
  event_name  text,
  ok          boolean,
  response    text,
  created_at  timestamptz default now()
);

-- ---------- 9. WA BOT SESSION (visit booking flow state) ----------
create table if not exists lc_wa_sessions (
  phone       text primary key,
  client_id   uuid references lc_clients(id) on delete cascade,
  lead_id     uuid references lc_leads(id) on delete cascade,
  step        text,                                 -- 'pick_date' / 'pick_time'
  data        jsonb default '{}',
  updated_at  timestamptz default now()
);

-- ---------- updated_at trigger ----------
create or replace function lc_touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists lc_leads_touch on lc_leads;
create trigger lc_leads_touch before update on lc_leads for each row execute function lc_touch();

-- =====================================================================
--  SECURITY: Saari tables RLS ON. Browser (anon key) ko DIRECT access nahi.
--  Frontend sirf "crm-actions" edge function se baat karta hai (PIN login).
--  Edge functions service_role key use karte hai (RLS bypass).
-- =====================================================================
alter table lc_clients      enable row level security;
alter table lc_projects     enable row level security;
alter table lc_team         enable row level security;
alter table lc_leads        enable row level security;
alter table lc_activities   enable row level security;
alter table lc_wa_messages  enable row level security;
alter table lc_site_visits  enable row level security;
alter table lc_capi_log     enable row level security;
alter table lc_wa_sessions  enable row level security;

-- ---------- First admin (PIN baad me badal dena!) ----------
insert into lc_team (name, role, pin)
select 'Deep Sir', 'admin', '1234'
where not exists (select 1 from lc_team where role='admin');
