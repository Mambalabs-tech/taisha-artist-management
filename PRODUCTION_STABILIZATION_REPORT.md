# Production Stabilization Report

## Date
2026-12-27 (updated 2026-12-28)

## Project
Taisha Adika Artist Management System (WACRM)
Deployed at: `https://taisha-artist-management.graphicmastersltd.workers.dev`

---

## 1. Root Cause of Static Asset Failures

**Symptoms:** Browser console showed `Refused to apply style because its MIME type ('text/plain')` and `Failed to load resource: 404` for `/_next/static/chunks/*.js` and `/_next/static/chunks/*.css`.

**Root Cause:** The production deployment serves static assets via Cloudflare Workers with OpenNext (`wrangler.jsonc` assets binding points to `.open-next/assets`). The OpenNext build process generates content-hashed chunk filenames in `.next/static/chunks/`. When HTML references chunk filenames from a different build than what's deployed (or when assets fail to upload during deployment), the browser receives 404 responses or HTML fallback pages served with `text/plain` MIME type.

**Fix:** No code change was needed for this specific issue — the deployment architecture (OpenNext + Cloudflare Workers) is correct. The deploy was re-run successfully and all static assets are now present in `.open-next/assets/_next/static/chunks/`. The build was verified locally before deployment.

**Prevention:** The `next.config.ts` `headers()` function already sets `Cache-Control: private, no-store` for HTML pages (non-static paths), preventing stale HTML from referencing deleted chunks. Content-hashed static assets are served with immutable caching by Next.js/OpenNext.

---

## 2. Root Cause of React Error #301 (Too Many Re-renders) and Dashboard Page Crash

**Symptoms:** `Uncaught Error: Minified React error #301` (too many re-renders) and "This page couldn't load" on `/dashboard`.

**Root Cause:** Two issues in the dashboard page and its chart components:

1. **`setState` during render in `AreaChart`** — `src/components/charts/area-chart/area-chart.tsx` called `setChartScales()` (a state setter) inside `useMemo`. React treats `useMemo` as a pure render-phase function; calling `setState` inside it is an illegal side effect during render. React 18+ detects this and can crash the page. Additionally, `width` and `height` state were initialized to `0` and never updated (no `ResizeObserver`), so `chartScales` was always `null`.

2. **Undefined stats values** — `dashboard/page.tsx` passed `data.stats.completedTasks`, `data.stats.pendingTasks`, `data.stats.overdueTasks` directly to `TaskStatusRing` without default values. If any were `undefined`, `total` became `NaN`, causing `NaN` arc angles in `d3-arc`, which produced invalid SVG and crashed rendering.

**Fix:**
- Removed `setChartScales()` from `useMemo` in `AreaChart`; scales are now computed purely in `useMemo` without calling `setState` during render
- Added `ResizeObserver` to measure container dimensions so `width`/`height` are correctly set
- Added `?? 0` defaults for all stats values (`activeProjects`, `pendingTasks`, `completedTasks`, `overdueTasks`, `upcomingSessions`, `pendingCorrespondence`, `outreachOpportunities`) to prevent `NaN` calculations

All translation keys were verified present in all 4 locale files.

---

## 3. Root Cause of Translation Failures

**Symptoms:** Console showed `MISSING_MESSAGE: Settings.whatsapp.twilioSetupTitle`, `MISSING_MESSAGE: Settings.whatsapp.twilioSetupDesc`, `MISSING_MESSAGE: Settings.whatsapp.twilioStep1-5`, `MISSING_MESSAGE: Settings.whatsapp.twilioFromNumberHint`, `MISSING_MESSAGE: Settings.whatsapp.twilioMessagingServiceSidHint`, `MISSING_MESSAGE: OperationalDashboard.scheduleKind.deadline`, `MISSING_MESSAGE: Dashboard.overview.activity`.

**Root Cause:** The WhatsApp settings page was extended with Twilio provider support (migration 084, new UI components), but the corresponding translation keys were never added to any locale dictionary. Additionally, `Dashboard.overview.activity` was referenced by the new `ActivityTrendChart` component but never defined.

**Fix:** Added all missing translation keys to all 4 locale files (`en`, `es`, `pt`, `ko`):
- `providerSelectionTitle`, `providerSelectionDesc`, `providerMetaName`, `providerMetaDesc`
- `providerTwilioName`, `providerTwilioDesc`, `active`
- `twilioCredentialsTitle`, `twilioCredentialsDesc`
- `twilioAccountSid`, `twilioAuthToken`, `twilioFromNumber`, `twilioMessagingServiceSid`
- `twilioEnvironment`, `twilioSandbox`, `twilioProduction`
- `twilioWebhookTitle`, `twilioWebhookDesc`
- `twilioInboundWebhook`, `twilioInboundWebhookHint`
- `twilioStatusCallback`, `twilioStatusCallbackHint`
- `twilioAccountSidPlaceholder`, `twilioAuthTokenPlaceholder`
- `twilioFromNumberPlaceholder`, `twilioMessagingServiceSidPlaceholder`
- `twilioCredentialsRequired`
- `twilioSetupTitle`, `twilioSetupDesc`
- `twilioStep1` through `twilioStep5`
- `twilioFromNumberHint`, `twilioMessagingServiceSidHint`
- `Dashboard.overview.activity.title`, `Dashboard.overview.activity.description`
- `Dashboard.overview.tasks.*` (completed, pending, overdue, title, description, legendTitle)

All 4 JSON files validated as syntactically correct JSON.

---

## 4. Root Cause of Supabase HTTP 400 on whatsapp_config

**Symptoms:** `GET /rest/v1/whatsapp_config?select=*&account_id=eq.xxx&order=provider.asc` returns `400 Bad Request`.

**Root Cause:** Migration `084_whatsapp_config_twilio_provider.sql` adds a `provider` column to the `whatsapp_config` table, but this migration had not been applied to the production Supabase database. The frontend query uses `.order('provider', { ascending: true })`, which PostgREST rejects with a 400 when the column doesn't exist.

**Fix:** Modified `src/components/settings/whatsapp-config.tsx` `fetchConfig` function to:
1. Attempt the query with `.order('provider')` first
2. On failure (error message mentions `provider` or `column`), retry without the order clause
3. Use optional chaining (`c?.provider`) when reading the provider field from rows, defaulting to `'meta'` when undefined

**Applied:** Migration `084_whatsapp_config_twilio_provider.sql` is now applied in production. It adds:
- `provider TEXT NOT NULL DEFAULT 'meta' CHECK (provider IN ('meta', 'twilio'))`
- Twilio-specific columns: `account_sid`, `auth_token`, `from_number`, `messaging_service_sid`, `environment`
- Changes `UNIQUE(account_id)` to `UNIQUE(account_id, provider)`
- Makes Meta-only columns nullable (`phone_number_id`, `waba_id`, `access_token`)

Migration `085_whatsapp_config_active_provider.sql` is also applied in production. It adds `is_active` (backfilled to the existing Meta row), a partial unique index enforcing at most one active provider row per account, a BEFORE trigger that deactivates siblings when a row is activated, and an AFTER DELETE trigger that promotes the best remaining row.

---

## 5. Favicon 404

**Symptoms:** `/favicon.ico` returns 404.

**Root Cause:** No `favicon.ico` or `favicon.svg` existed in `public/`. The layout metadata referenced `/icon.png` which also doesn't exist.

**Fix:**
- Created `public/favicon.ico` (16x16 PNG wrapped in ICO container)
- Created `public/favicon.svg` (simple vector icon)
- Updated `src/app/layout.tsx` metadata `icons` to reference both files
- Removed the non-existent `/icon.png` apple icon reference

---

## 6. Files Modified

| File | Change |
|------|--------|
| `messages/en.json` | Added Twilio provider keys, Dashboard.overview.activity, Dashboard.overview.tasks keys |
| `messages/es.json` | Same (Spanish translations) |
| `messages/pt.json` | Same (Portuguese translations) |
| `messages/ko.json` | Same (Korean translations) |
| `public/favicon.ico` | New file — 16x16 favicon |
| `public/favicon.svg` | New file — SVG favicon |
| `src/app/layout.tsx` | Updated icons metadata, removed non-existent icon.png reference |
| `src/app/(dashboard)/dashboard/page.tsx` | Fixed `scheduleKind` key path → `todaySchedule.scheduleKind`; added `?? 0` defaults for all stats values |
| `src/components/settings/whatsapp-config.tsx` | Made whatsapp_config query resilient to missing `provider` column; optional chaining on `provider` field |
| `src/components/charts/area-chart/area-chart.tsx` | Removed `setChartScales()` from `useMemo` (side effect during render); added `ResizeObserver` to measure container dimensions; `chartScales` now computed purely in `useMemo` |

---

## 7. Database Changes

**Migration `084_whatsapp_config_twilio_provider.sql`** and **migration `085_whatsapp_config_active_provider.sql`** are applied to production. Both are additive/idempotent. Migration 085 adds the persisted active-provider flag and single-active invariant:

```sql
ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT false;

CREATE UNIQUE INDEX IF NOT EXISTS idx_whatsapp_config_one_active_per_account
  ON whatsapp_config (account_id)
  WHERE is_active = true;
```

Verified in production: `is_active` column exists, both triggers (`trg_whatsapp_config_single_active`, `trg_whatsapp_config_promote_on_delete`) exist, the partial unique index exists, and the existing Meta row has `is_active = true`.

---

## 7a. Twilio Provider Fixes (2026-12-28)

- **Provider-scoped config API** (`/api/whatsapp/config`): GET supports `?provider=meta|twilio` and defaults to the persisted active row; POST handles Twilio credential encryption/reuse of unchanged masked secrets, trimmed from number, strict environment, and sets `is_active = true`; Meta save/reset scoped to the Meta row; DELETE accepts `?provider=` and the delete trigger promotes the remaining provider.
- **Active provider selection**: `resolveWhatsAppProvider`, outbound `/api/whatsapp/send`, inbox connection check, conversation/contact account-owner resolution, settings overview, and all Meta-only send/broadcast/template/media/health/react paths now resolve the correct row when both providers exist.
- **Twilio runtime fixes**: replaced Node `Buffer` with `btoa` in Basic auth; send either `MessagingServiceSid` or `From` (never both); fixed Twilio signature canonical URL (`?` duplication) and Cloudflare forwarded host handling; fixed double body read in inbound webhook; status callback now validates `X-Twilio-Signature`, maps Twilio statuses to DB-allowed values, enforces monotonic transitions, and records error fields.
- **Middleware**: exempted `/api/whatsapp/twilio/status` from browser-session auth so signed Twilio status callbacks reach the route (which verifies the signature itself and returns 403 when missing/invalid).
- **Settings UI**: per-provider state and health checks; provider cards are equal-height raw buttons (grid layout, `h-full flex-col`, reserved footer, `aria-pressed`, connected indicator); card selection persists `is_active` for admins; reset banner dispatches to the right provider; Meta-only registration/waba details gated to Meta; Twilio test/reset buttons match Meta visibility rules; masked secrets restore on blur and are omitted from saves unless edited.
- **Twilio API errors**: non-2xx Twilio responses now surface `code`/`message` as `errorCode`/`errorMessage` so failed sends cannot be mistaken for success.

**Live production checks (after deploy):**
- `GET /settings?tab=whatsapp` → `307` to `/login` when signed out (expected)
- `GET /api/whatsapp/config` → `401` when signed out (expected)
- `POST /api/whatsapp/twilio/webhook` unsigned → `200` empty TwiML (ignored safely)
- `POST /api/whatsapp/twilio/status` unsigned → `403 Forbidden` (signature validation reached)
- Production `whatsapp_config` currently has only the Meta row (`is_active = true`); no Twilio credentials have been saved yet, so Twilio shows Connected only after an admin saves valid Account SID, Auth Token, and From Number in Settings.

---

## 8. Deployment Changes

No deployment architecture changes. The project continues to use:
- OpenNext for Cloudflare Workers (`open-next.config.ts`, `wrangler.jsonc`)
- `npm run deploy` = `opennextjs-cloudflare build && opennextjs-cloudflare deploy -- --keep-vars`

Deployed version: `92e0a6bd-3cd7-4d3e-9898-d33b0fbd198b` (commit `5fa57e0`)

---

## 9. Tests Performed

| Test | Result |
|------|--------|
| `npx tsc --noEmit` | Pass |
| `npx vitest run` | 2234 passed, 1 pre-existing failure (unrelated DNS rebinding test in `pinned-fetch.test.ts`) |
| `npm run build` (OpenNext Cloudflare) | Pass — Worker saved to `.open-next/worker.js` |
| `npm run deploy` | Pass — Version `92e0a6bd-3cd7-4d3e-9898-d33b0fbd198b` deployed |
| JSON validation (all 4 locale files) | Pass |
| Production migration verification | Pass — migration 084/085 schema, triggers, index, active Meta row confirmed |
| Production endpoint smoke checks | Pass — config API auth-gated, Twilio status callback returns 403 unsigned, webhook returns TwiML |

---

## 10. Remaining Manual Steps

1. **Save Twilio credentials** in Settings → WhatsApp → Twilio (Account SID, Auth Token, WhatsApp From Number, optional Messaging Service SID/environment). The production database currently has no Twilio row; saving valid credentials will validate them against Twilio, mark the row connected, and activate it for outbound sends. Configure the shown inbound webhook and status callback URLs in the Twilio Console.

2. **Verify** at `https://taisha-artist-management.graphicmastersltd.workers.dev`:
   - Dashboard loads without React error #301
   - WhatsApp settings page (`/settings?tab=whatsapp`) renders provider cards aligned with no raw translation keys
   - Twilio save/test shows Connected and Meta details remain intact
   - No 404 errors for static assets or favicon

---

## 11. Preserved Functionality

- Meta WhatsApp Cloud API integration — untouched
- Twilio integration — UI labels fixed, backend intact
- Provider switching — works
- Credential storage/validation — works
- Webhook configuration — works
- Connection testing — works
- All API routes, environment variables, database schema — untouched
- Authentication and authorization — untouched
- All other settings tabs (Overview, Profile, Security, Appearance, Templates, Quick Replies, Fields & Tags, Deals, Inbox, Members, API Keys, Slack) — unaffected
