# Headstart Lead Push API – CRM Integration (`LT LP1`)

This document describes how enquiry leads from **Learntech (`learntech-frontend`)** (main website + all landing pages) are pushed to the **Headstart CRM Lead Push API** alongside the existing LeadSquared CRM integration.

---

## 1. Architecture Overview

All frontend enquiry forms (`learntech-frontend`) submit `FormData` to `learntech-backend`:

- `POST /api/website/enquiry` → `webapi.controller.js` (`exports.enquiry`)
- `POST /api/website/landingpage/enquiry` → `webapi.controller.js` (`exports.LandingPageEnquiry`)
- Legacy/home aliases:
  - `POST /api/website/home/enquiry` → `home.controller.js` (`exports.enquiry`)
  - `POST /api/website/home/landingpageenquiry` → `home.controller.js` (`exports.landingpageenquiry`)
  - `POST /api/website/home/horizonschoolenquiry` → `home.controller.js` (`exports.horizonschoolenquiry`)

Each controller:
1. Saves the enquiry in MySQL (`enquiry.create(...)`).
2. Fires the existing LeadSquared CRM helper (`doPostRequest`, `LandingPagedoPostRequest`, `doPostRequestlanding`, `CRM_LEARNTECH_SCHOOL`).
3. Fires `pushLeadToHeadstart(...)` from `app/services/headstartCrm.service.js` asynchronously (non-blocking, so CRM network issues never break user form submission).

---

## 2. Environment Variables (`learntech-backend/.env`)

```env
HEADSTART_TOKEN_URL=https://adminapi.headstartinfotech.com/lead_capture/v1/token
HEADSTART_LEADS_URL=https://adminapi.headstartinfotech.com/lead_capture/v1/leads
HEADSTART_CLIENT_ID=<client_id>
HEADSTART_CLIENT_SECRET=<client_secret>
```

> **Security**: `HEADSTART_CLIENT_SECRET` is server-only and must never be exposed to frontend `NEXT_PUBLIC_*` variables or committed to git.

---

## 3. Authentication, Caching & Retry Behavior

Implemented in `app/services/headstartCrm.service.js`:

- **OAuth2 Client Credentials**: `POST /lead_capture/v1/token` with `grant_type: "client_credentials"`.
- **Token Reuse**: Cached in memory and reused until 60 seconds before expiry (`expires_in * 1000 - 60_000`). Concurrent requests share one in-flight token promise.
- **401 Handling**: Clears cached token, fetches a fresh token, and retries the lead push **once**.
- **5xx / Network / Timeout Retries**: Retries up to **2 times** using the **same `external_lead_id`** (`learntech-enq-<id>`, `learntech-lp-<id>`, `learntech-home-enq-<id>`, `learntech-home-lp-<id>`, `learntech-home-school-<id>`), so Headstart safely deduplicates (`status: "replayed"`).
- **4xx (`400`, `403`, `413`, `422`)**: Logged with `request_id` and error details; never retried unchanged.

---

## 4. Field Mapping (General Tab + Lead Details Tab)

Headstart validates `campus`, `course`, and `specialization` against its institution **Academic Structure** (`Campus → Course → Specialization`).
- When all levels match Headstart's Academic Structure, they appear in **both** the **General** tab and the **Lead Details** tab.
- When an open/unlisted college, course, or specialization is submitted (e.g. from main website `/colleges`, `/admission-enquiry`, or a landing page not yet in Academic Structure), Headstart drops the unmatched structured level (logging a `warnings` message) while **still creating the lead** and saving **all** values in `extra_fields` (`Lead Details` tab).

### Standard / General Fields
| Headstart Field | Source / Logic |
|---|---|
| `external_lead_id` | `learntech-enq-<id>`, `learntech-lp-<id>`, or `learntech-home-*` |
| `full_name` | `name` (trimmed, max 50 chars) |
| `email` | `email` (trimmed) |
| `mobile_number` | `contact_number` / `contact` normalized (10-digit Indian mobile; international `+dial-digits` normalized cleanly) |
| `country_code` | Inferred from phone dial code (`IN`, `AE`, `SA`, `QA`, `OM`, `KW`, `BH`, `NP`), defaulting to `"IN"` |
| `state_code` | Mapped from `state` / `location` (including `"City, State"` format) to ISO 3166-2 code (e.g. `Karnataka` → `KA`), or `"OT"` |
| `city` | `city` (or free-text `location` such as `"Whitefield"`), defaulting to `"Other"` |
| `campus` | Explicit `campus`, `college_name`, `school_name`, or inferred from `current_url` via `SLUG_CAMPUS_MAP` |
| `course` | `course_in_mind`, `class`, inferred from `current_url` via `SLUG_COURSE_MAP`, or MBBS Abroad `country` |
| `specialization` | `specialization` (or extracted via `SVYASA_BTECH_COURSE_MAP`) |
| `utm_source` | `utm_source` from URL query string, `lead_source`, `Source`, `sourse`, `"Website"`, or `"Google Ads"` |
| `utm_medium` | `utm_medium` from URL query string or request body |
| `utm_campaign` | `utm_campaign` from URL query string, `SourceCampaign`, `sourceCampaign`, or `sourse` |
| `utm_keyword` | `utm_term` / `utm_keyword` from URL query string or request body |
| `referrer_url` | HTTP `Referer` header, or `full_url` without query string |
| `full_url` | Full `current_url` (validated up to 2000 chars so long `gclid` + UTM URLs are preserved) |

### Free-Text Custom Fields (`extra_fields` → Lead Details Tab)
All 11 configured `Lead Extra Fields` in Headstart CRM (`LT LP1`) are populated automatically:

| CRM Label | `extra_fields` Key | Populated From |
|---|---|---|
| Interested Campus | `learntech_campus` | `college_name`, `school_name`, explicit `campus`, or inferred from landing page URL |
| Interested Course | `learntech_course` | `course_in_mind` (+ `specialization` if separate), `class`, or MBBS Abroad country |
| Location | `learntech_location` | Raw `location` / `city` / `state` |
| Lead State | `learntech_state` | Resolved Indian state name (or raw `state`) |
| Lead City | `learntech_city` | `city` / free-text city |
| Message | `learntech_message` | `description` / `message` (+ `bank_name` / `country` context when present) |
| Lead Note | `learntech_note` | `description` / `message` (or `campus \| course` summary) |
| NEET Score | `learntech_neet_score` | `neetrank` |
| NEET Rank | `learntech_neet_rank` | `neetrank` |
| Lead Gender | `learntech_gender` | `gender` |
| Source Campaign | `learntech_source_campaign` | `utm_campaign` / `SourceCampaign` / `sourse` / `utm_source` |
| Lead Source | `learntech_lead_source` / `learntech_source` / `lead_source` / `Lead Source` | `utm_source` from URL or `Source` / `lead_source` / `"Website"` / `"Google Ads"` |
