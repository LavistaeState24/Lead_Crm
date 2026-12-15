# Lavista Lead CRM — Setup Guide

Meta Lead Ads → CRM → WhatsApp bot (brochure, details, site visit) → telecaller → junk/quality wapas Meta ko (Conversions API). Multi-client.

```
Lead form bhara (FB/IG)
   │  webhook (2-5 sec)
   ▼
meta-lead-webhook ──► lc_leads me save ──► telecaller auto-assign (sabse kam open leads)
   │                                    └► Meta ko "Lead" event (CAPI)
   ▼
WhatsApp template: Brochure PDF + [Project Details] [Schedule Visit] [Call Me]
   │  client button dabata hai
   ▼
whatsapp-webhook (bot) ──► details / brochure / date-list → time-list → Visit CONFIRMED
   │
   ▼
CRM (index.html) ──► telecaller call karta hai, status badalta hai
                     Interested / Visit Done / Booked / JUNK (reason ke saath)
                     └► har status change → Meta CAPI event (junk_lead, qualified_lead, site_visit_done…)
```

## Files

| File | Kya hai |
|---|---|
| `supabase/schema.sql` | Saari tables (lc_ prefix — purane CRM tables se clash nahi hoga) |
| `supabase/functions/meta-lead-webhook` | Meta lead receive + WhatsApp welcome + CAPI "Lead" |
| `supabase/functions/whatsapp-webhook` | WhatsApp bot (details, brochure, visit booking, call-back) |
| `supabase/functions/crm-actions` | CRM ka API (PIN login, leads, status, visits, settings) |
| `supabase/functions/_shared/lib.ts` | Common code (WhatsApp send, CAPI, etc.) |
| `index.html` | CRM frontend (admin + telecaller). GitHub Pages pe daalo |

---

## STEP 1 — Supabase (aapka naya project `vvkcxgnbiqqijkgdtssx`)

1. **SQL Editor** → `schema.sql` paste → Run. (Default admin PIN = `1234` — login ke baad Team me badal dena.)
2. **Edge Functions deploy** (Supabase CLI se, laptop pe):
   ```bash
   npm i -g supabase
   supabase login
   supabase link --project-ref vvkcxgnbiqqijkgdtssx
   supabase functions deploy meta-lead-webhook --no-verify-jwt
   supabase functions deploy whatsapp-webhook  --no-verify-jwt
   supabase functions deploy crm-actions       --no-verify-jwt
   ```
   (CLI nahi chahiye to Dashboard → Edge Functions → "Deploy a new function" me har `index.ts` paste karo; `_shared/lib.ts` ka code har file ke upar paste karke import line hata do. Settings me **"Verify JWT" OFF** karna.)
3. **Secrets** (Dashboard → Edge Functions → Secrets):
   | Name | Value |
   |---|---|
   | `META_VERIFY_TOKEN` | koi bhi secret word, e.g. `lavista_leads_2026` |
   | `META_APP_SECRET` | Meta App → Settings → Basic → App Secret |
   | `CRM_SECRET` | random lamba password (login tokens sign karne ke liye) |
   | `GRAPH_VERSION` | `v23.0` (optional) |

## STEP 2 — Meta App (ek hi app saare clients ke liye)

1. developers.facebook.com → **Create App** → type **Business** → apna Business Portfolio select.
2. Products add karo: **Webhooks**, **WhatsApp**, (Marketing API auto).
3. **Webhooks → Page** → Callback URL:
   `https://vvkcxgnbiqqijkgdtssx.supabase.co/functions/v1/meta-lead-webhook`
   Verify token = `META_VERIFY_TOKEN` → Verify → **`leadgen`** field subscribe.
4. **Business Settings → System Users** → Admin system user banao → assets assign karo (har client ka Page, Ad account, WhatsApp account, Dataset) → **Generate token** with permissions:
   `leads_retrieval, pages_manage_metadata, pages_show_list, pages_read_engagement, ads_management, business_management, whatsapp_business_messaging, whatsapp_business_management`
   Ye token never-expire hota hai — Page token, CAPI token, WA token teeno me ye use kar sakte ho. (Page ka alag token chahiye to: `GET /{page-id}?fields=access_token` isi token se.)
5. Har client ke Page ko app se subscribe karo (ek baar, Graph API Explorer me):
   `POST /{page-id}/subscribed_apps?subscribed_fields=leadgen` (page token ke saath)
6. **Leads Access Manager** (Business Settings → Integrations → Leads Access) me apni app ko us Page ke leads ka access do — warna lead fetch fail hoga.
7. App ko **Live mode** me daalo (privacy policy URL chahiye — Scalixo/LMA site ka koi bhi page chalega).

## STEP 3 — WhatsApp Cloud API (har client ka number ya ek common number)

1. WhatsApp Manager me number add + verify → **Phone Number ID** copy.
2. App → WhatsApp → Configuration → Webhook:
   `https://vvkcxgnbiqqijkgdtssx.supabase.co/functions/v1/whatsapp-webhook` + same verify token → **`messages`** subscribe.
3. **Template banao** (WhatsApp Manager → Message templates), name `lead_welcome`, category **Marketing**:
   - **Header:** Document
   - **Body:**
     ```
     Hello {{1}} 👋
     {{2}} me interest dikhane ke liye thank you! 🏡
     Project brochure attached hai. Niche se option chuniye 👇
     ```
   - **Buttons (Quick reply)**, isi order me: `Project Details`, `Schedule Visit`, `Call Me`
   - Language jo choose karo wahi CRM ke client settings me (`en` / `hi`).
   ⚠️ Header Document hai, isliye har project me **Brochure PDF public link** zaroor dalna (Supabase Storage public bucket ka link best hai).
4. Ek number pe multiple clients chahiye? Abhi design "1 client = 1 WA number" hai (bot ko pata chalta hai kaun sa project). Same number sab clients pe chalana ho to bata dena — routing add kar dunga.

## STEP 4 — Meta CAPI (junk kam karne wala part)

1. Events Manager → **Connect data source → CRM** → dataset banao (har client ka alag) → **Dataset ID** copy.
2. CRM → Clients & Projects → client edit → Dataset ID + System User token daalo.
3. 2-3 din leads chalne do aur telecallers ko roz status/junk mark karwao. Events Manager → dataset → **Conversion Leads** setup me target stage chuno (recommended `visit_scheduled` ya `qualified_lead`).
4. Meta verify kar le, phir campaign duplicate karke performance goal **"Maximise number of conversion leads"** rakho.

CRM status → Meta event mapping:

| CRM status | Meta event |
|---|---|
| New (lead aate hi) | `Lead` |
| WA Replied | `wa_engaged` |
| Contacted | `contacted` |
| Interested | `qualified_lead` |
| Visit Scheduled | `visit_scheduled` |
| Visit Done | `site_visit_done` |
| Booked | `booking_done` |
| Not Interested | `not_interested` |
| **Junk** | **`junk_lead`** |

Note: Meta event lead banne ke 7 din ke andar hi accept karta hai — isliye junk same day / next day mark karna.

## STEP 5 — Frontend

1. `index.html` me upar:
   ```js
   const SUPABASE_URL = "https://vvkcxgnbiqqijkgdtssx.supabase.co";
   const SUPABASE_ANON_KEY = "…anon key…";
   ```
2. GitHub repo `lavista-crm` me `/leads/index.html` naam se upload → `https://lavistaestates24.github.io/lavista-crm/leads/`
3. Login PIN `1234` → Clients & Projects → client + project add → Team → telecallers add (har ek ka PIN).
4. Testing: Meta ka **Lead Ads Testing Tool** (developers.facebook.com/tools/lead-ads-testing) se test lead bhejo → 5 sec me CRM me dikhni chahiye + WhatsApp aana chahiye.

## Purani Excel leads / missed leads
Clients & Projects → **"⟳ Meta se leads sync"** — project me Form IDs dale ho to last 50 leads kheench lega (duplicate skip).

## Kharcha (approx.)
- Supabase free plan: chal jayega (500 MB DB). Project pause na ho isliye aapka existing ping workaround chalu rakhna.
- WhatsApp: welcome template = Marketing message (per message charge, India). Client reply ke baad 24 ghante tak bot ke saare replies free (service window).
- Meta CAPI: free.

## Security
- Browser se tables direct access nahi (RLS on, koi policy nahi). Sab kuch `crm-actions` function se, PIN login + signed token.
- Tokens CRM me masked dikhte hai.
- Telecaller sirf apni assigned + unassigned leads dekh sakta hai (aur sirf allowed clients).
