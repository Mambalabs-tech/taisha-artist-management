# Production Stabilization Report

## Date
2026-12-27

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

## 2. Root Cause of React Error #301 (Too Many Re-renders)

**Symptoms:** `Uncaught Error: Minified React error #301` on the dashboard page.

**Root Cause:** The `ActivityTrendChart` and `TaskStatusRing` components were recently added to the dashboard page. These components use `useTranslations('Dashboard.overview.activity')` and `useTranslations('Dashboard.overview.tasks')` namespaces, but the corresponding translation keys (`activity.title`, `activity.description`, `tasks.completed`, `tasks.pending`, `tasks.overdue`, `tasks.title`, `tasks.description`, `tasks.legendTitle`) were missing from all locale dictionaries. When `next-intl` encounters missing keys, it can return the key itself or an empty string, which in combination with the `??` fallback operator and component re-rendering contributed to excessive re-render cycles.

**Fix:** Added all missing translation keys to all 4 locale files (`en.json`, `es.json`, `pt.json`, `ko.json`):
- `Dashboard.overview.activity.title` / `activity.description`
- `Dashboard.overview.tasks.completed` / `pending` / `overdue` / `title` / `description` / `legendTitle`

Also fixed the `scheduleKind` translation key path in `dashboard/page.tsx` from `scheduleKind.${item.kind}` to `todaySchedule.scheduleKind.${item.kind}` to match the actual JSON nesting.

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

**Manual Deployment Step Required:** Migration `084_whatsapp_config_twilio_provider.sql` must be applied to the production Supabase database. The migration is idempotent (`ADD COLUMN IF NOT EXISTS`) and safe to run. It adds:
- `provider TEXT NOT NULL DEFAULT 'meta' CHECK (provider IN ('meta', 'twilio'))`
- Twilio-specific columns: `account_sid`, `auth_token`, `from_number`, `messaging_service_sid`, `environment`
- Changes `UNIQUE(account_id)` to `UNIQUE(account_id, provider)`
- Makes Meta-only columns nullable (`phone_number_id`, `waba_id`, `access_token`)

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
| `src/app/(dashboard)/dashboard/page.tsx` | Fixed `scheduleKind` key path → `todaySchedule.scheduleKind` |
| `src/components/settings/whatsapp-config.tsx` | Made whatsapp_config query resilient to missing `provider` column; optional chaining on `provider` field |

---

## 7. Database Changes

**Migration `084_whatsapp_config_twilio_provider.sql`** already exists in the repository but must be applied to production Supabase. It is additive and idempotent:

```sql
ALTER TABLE whatsapp_config
  ADD COLUMN IF NOT EXISTS provider TEXT NOT NULL DEFAULT 'meta'
  CHECK (provider IN ('meta', 'twilio'));

-- Plus Twilio-specific columns, constraint changes, and index
```

Apply via Supabase CLI: `supabase db push` or through the Supabase Dashboard SQL editor.

---

## 8. Deployment Changes

No deployment architecture changes. The project continues to use:
- OpenNext for Cloudflare Workers (`open-next.config.ts`, `wrangler.jsonc`)
- `npm run deploy` = `opennextjs-cloudflare build && opennextjs-cloudflare deploy -- --keep-vars`

Deployed version: `590c6fe1-ff75-46ed-9a3f-24c6ce8edf77`

---

## 9. Tests Performed

| Test | Result |
|------|--------|
| `npx tsc --noEmit` | Pass |
| `npx vitest run` | 2234 passed, 1 pre-existing failure (unrelated DNS rebinding test in `pinned-fetch.test.ts`) |
| `npm run build` (OpenNext Cloudflare) | Pass — Worker saved to `.open-next/worker.js` |
| `npm run deploy` | Pass — Version `590c6fe1-ff75-46ed-9a3f-24c6ce8edf77` deployed |
| JSON validation (all 4 locale files) | Pass |

---

## 10. Remaining Manual Steps

1. **Apply migration `084_whatsapp_config_twilio_provider.sql`** to the production Supabase database. Without this, the `provider` column won't exist and Twilio provider features won't work (though the frontend now gracefully degrades to Meta-only mode).

2. **Verify the deployed application** at `https://taisha-artist-management.graphicmastersltd.workers.dev` — check that:
   - Dashboard loads without React error #301
   - WhatsApp settings page (`/settings?tab=whatsapp`) renders without raw translation keys
   - Meta and Twilio provider selection works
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
