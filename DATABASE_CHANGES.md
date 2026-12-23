# Database Changes

## Applied in this work

- Applied all 68 checked-in migrations through `070_whatsapp_config_app_secret_binding.sql` to the production Supabase project on 2026-12-21. The CLI confirmed migration history through 070 afterward.
- The project had no public application tables, no migration history, and no Storage buckets before the push. Migration 017 created the existing Auth user's profile and account; no seed data was applied.
- Used `--skip-vault`; no Vault secrets, custom roles, or seed data were changed.
- Verified afterward: 37 public tables exist, all have RLS enabled, `profiles`, `conversations`, and `pipelines` exist, `dashboard_overview` exists, and the existing profile is linked to its account.
- Reloaded `/dashboard`, `/agents`, and `/flows`; the original schema errors no longer appeared. Flows displays its expected empty state.

## Existing baseline

- Supabase migrations are under `supabase/migrations/`. Production baseline is now migration 071 (artist-workspace bundle, sections 071–076) plus migrations 077 (Slack integration) and 078 (Slack recording review RPC), all applied to production Supabase (`elegypnloehfpeynxehd`) on 2026-12-23 via `supabase db push`. Migration history confirmed remotely: 071, 077, 078 recorded in `supabase_migrations.schema_migrations`.
- The current schema uses `accounts` and `profiles.account_id` for tenant isolation. Operational tables are account-scoped and guarded by RLS.
- Existing entities include contacts, tags, conversations/messages, pipelines/deals, broadcasts, automations/flows, notifications, account invitations, API keys, and AI configuration/usage.
- Storage buckets `avatars`, `flow-media`, and `chat-media` are private in migration 069; user-facing media access is mediated by an ownership-checking API route.

## Artist-workspace migration bundle drafted, not applied

- Section 071 of `071_artist_workspace_bundle.sql` adds the default artist-role lookup and account-scoped projects, milestones, tasks, and task comments, with composite tenant-consistent foreign keys, indexes, update timestamps, grants, and RLS policies. It also extends `redeem_invitation`'s old-account data guard to cover all four new tables before it can delete an empty account.
- CI schema assertions and tenant-write checks cover the new tables, owner/assistant/artist role mapping, read isolation, task/comment writes, and cross-account references.
- The original section 071 applied successfully to an isolated disposable PostgreSQL 14 instance; direct checks covered role mapping, tenant RLS, account-change/profile-delete cleanup, and task/milestone delete cleanup. The consolidated bundle and its later sections have not been run as a whole.
- Section 071's latest draft extends `redeem_invitation` to protect new tenant data. The user requested the combined SQL for later manual execution. No artist-workspace changes have been applied to production; the direct database endpoint requires IPv6, unavailable on this network. No local Supabase reset or production schema write was performed.

### Section 072: Outreach

- Adds account-scoped `artist_correspondence` and `artist_follow_ups`, linked to existing WACRM contacts, conversations, and deals. Relationship triggers reject cross-account or cross-contact references; RLS and restricted column grants permit managers/assistants to create records and update follow-up status while retaining account-scoped reads.
- Extends invitation cleanup to prevent account deletion when either new table contains data. This section follows 071 in the combined file.
- CI fixtures cover account isolation, cross-account references, and manager writes; schema assertions cover table RLS, relationship guards, and update grants. These database scripts remain unrun, and the combined bundle has not been applied to the connected database.
- The `/outreach` UI and API routes are implemented in code. Correspondence is record-keeping only; this feature never sends messages.

### Section 073: Calendar

- Adds one-time calendar events scoped by `account_id`, with tenant-consistent validation for linked contacts, projects, and deals; RLS; restricted user update grants; account-wide conflict checks in the API; and cancellable/restorable event status.
- Adds an in-app calendar-reminder notification type and a `service_role`-only database processor. It also extends profile cleanup and `redeem_invitation` so event creator references and old-account data are handled safely.
- Depends on sections 071–072. The combined file remains unapplied; no live schema was changed.
- The reminder processor requires an external scheduler to call `/api/artist/calendar/reminders/cron`, plus `AUTOMATION_CRON_SECRET` and `SUPABASE_SERVICE_ROLE_KEY`. No scheduler or server-only key is configured/verified here.
- Calendar account-isolation fixtures, cross-account reference checks, status/update-grant checks, and schema assertions have been added to the repository CI scripts. They remain unrun pending database verification.

### Section 074: Recording

- Adds account-scoped songs, sessions, metadata-only versions, and append-only approval/change-request history. Same-account project/song/session relationships are checked by triggers and server-side reference validation.
- RLS and restricted grants allow managers/assistants to create records and manage song/session statuses, while Artists, Managers, and Assistants can read and review submitted versions only through the authorized transition function.
- Profile cleanup and invitation cleanup guards include the new recording tables. Schema assertions and tenant fixtures cover account isolation, cross-account references, review history, role enforcement, and restricted grants.
- Depends on sections 071–073. The database tenant/schema scripts have not been run; no live schema change or reset was performed.
- Recording versions contain labels and notes only. Audio file uploads, storage buckets, and fake production records are intentionally excluded.

### Section 075: Private documents

- Adds tenant-owned file metadata, optional same-account CRM contact/project links, private account-scoped `artist-documents` Storage, and a 16 MiB allowlist for PDF, Office, text/CSV, and common image files.
- Managers and Assistants can upload/delete; Artist, Manager, and Assistant roles can read metadata and download via authenticated 60-second signed URLs. Producers, Recording Engineers, and project collaborators cannot access documents. The client never receives or persists public Storage URLs or raw object paths.
- RLS protects metadata and Storage paths; relationship triggers reject cross-account links, profile cleanup clears departed-user references, and a database guard prevents account deletion while document metadata remains.
- Depends on sections 071–074. Schema/tenant SQL checks are added but have not been run; no live Storage bucket or database change was made.
- Existing CRM contact notes and artist correspondence remain the relationship-history sources; no duplicate history table was added.

### Section 076: Team and project sharing

- Adds separately assigned Producer and Recording Engineer workspace roles; account owners/admins remain Managers, and other members retain the existing account-role mapping unless assigned.
- The migration adds manager-controlled project share records and single-use, seven-day invitation links. Accepted collaborators keep their own account and receive RLS-protected read access only to the explicitly shared, unarchived project, its milestones, and its tasks. Task comments, files, CRM data, recordings, and other account resources remain unavailable.
- Recording RLS and the review transition function are extended to enforce the selected Producer and Recording Engineer capabilities. Role assignments are manager-only; shared project access is read-only and revocable.
- Profile cleanup removes stale workspace-role assignments and share records created by departing members. The invitation-account cleanup guard also checks the new account-owned tables before moving a profile. Invite tokens are hashed at rest; plaintext is returned only once to the manager, who must share it explicitly.
- Schema assertions and tenant-write fixtures now cover assigned-role access, Producer recording actions, invitation acceptance, shared project/task reads, write denial, and isolation from files and account-wide data. These SQL checks have not been run.
- Depends on sections 071–075 and remains unapplied as part of the combined file. No production migration, database reset, or live schema change occurred.

### Section 077: Slack integration

- Adds six account-scoped tables: `slack_connections`, `slack_channel_mappings`, `slack_event_deliveries`, `slack_inbound_events`, `slack_oauth_states`, and `slack_user_mappings`.
- `slack_connections.bot_token` is AES-256-GCM encrypted at rest and excluded from every `anon`/`authenticated` column grant; only `service_role` can read it. All Slack API traffic is server-only.
- RLS on every table; `is_account_member(account_id)` policies isolate account data. Admins manage connections/channel mappings/user mappings; all members can read their own account's rows.
- `slack_event_deliveries` uses a unique `(account_id, event_key)` index as the idempotency boundary for outbound notification retries.
- `slack_oauth_states` stores single-use OAuth state bound to account + user with a TTL.
- CI schema assertions cover Slack table RLS and least-privilege grants; tenant-write fixtures cover account isolation, client token denial, and admin mapping writes.
- Additive; depends on the 071 artist-workspace bundle for the referenced `accounts`/`profiles` tables.

### Section 078: Slack recording review RPC

- Adds `review_artist_recording_version(p_version_id, p_action, p_notes, p_acting_user_id)`, a SECURITY DEFINER function that records an approve/changes_requested review decision with an explicit acting user. This lets the Slack interactive-actions route (server-side service_role) record review decisions without relying on `auth.uid()`.
- Grants EXECUTE to `authenticated` and `service_role`.

### Section 079: Phase 8 AI & automation notification types

- Extends the `notifications.type_check` constraint with three new types: `task_due_reminder`, `recording_review_reminder`, `artist_daily_briefing`.
- Adds `notifications_type_created_idx` index on `(type, created_at DESC)`.
- Applied to production on 2026-12-23 alongside migrations 071–078.

## Phase 9: Reports & Analytics

No new migration required. Report APIs read from existing artist_* tables (artist_projects, artist_tasks, artist_recording_versions, artist_calendar_events) and notifications, all already covered by RLS and migration 079's notification types. Reports are served via `GET /api/reports/*` routes with server-side authorization via `getCurrentAccount()` / `getCurrentArtistWorkspaceRole()`.

## Still proposed

- Calendar participants and recurrence support.
- Additional notification types and data links.

All further proposals require detailed schema/RLS review before implementation. New changes must be additive, account-scoped, indexed, and tested. Existing migrations must not be edited, and production migrations require explicit confirmation.
