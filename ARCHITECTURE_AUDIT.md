# Architecture Audit

**Date:** 2026-12-21  
**Scope:** Current repository state before artist-management implementation. This is a source review only; no database was queried or changed.

## 1. Existing architecture

- Private Next.js App Router application using Next.js 16.4.6, React 19.2.4, TypeScript 6, Tailwind CSS 4, and `next-intl`.
- The root package is an npm-managed application. A separately packaged TypeScript MCP server lives in `mcp-server/`.
- Application routes are grouped under `src/app/(auth)` and `src/app/(dashboard)`. API route handlers live under `src/app/api/`.
- Most dashboard pages are client components that query Supabase directly through the browser client. Server routes and server components use the SSR client and shared authorization helpers.
- Supabase is the persistence layer: PostgreSQL migrations are under `supabase/migrations/`; at audit time, the 68-file applied baseline ended at migration 070. Migration 071 has since been drafted for artist projects/tasks and is not applied.
- Vitest, ESLint, TypeScript, and a CI workflow cover tests, lint, type-checking, and production builds. Migration CI replays migrations against a temporary database.
- At audit time, the root page contained an artist music landing page, `/music` redirected to `/`, and `/music/[slug]` exposed public release pages. Those music routes now redirect to `/`; `/` redirects into the protected dashboard, and `/crm` is the protected app entry. Current artist site files and other uncommitted worktree changes are not to be discarded wholesale.

## 2. Reusable WACRM functionality

| Capability | Existing implementation | Reuse assessment |
|---|---|---|
| Authentication | Supabase Auth, `src/hooks/use-auth.tsx`, `src/lib/supabase/*`, auth routes | Keep; strengthen route enforcement for the private workspace. |
| Accounts and membership | `accounts`, `profiles.account_id`, invitations, account RPCs, `is_account_member` | Reuse as the artist workspace tenant boundary. |
| Role checks | `src/lib/auth/roles.ts`, `requireRole()` in `src/lib/auth/account.ts`, `useCan()` | Reuse the server/API guard pattern. Existing account roles do not represent the requested artist-specific roles. |
| Contacts | `contacts`, tags, contact notes, custom fields, contact UI and import | Extend; avoid creating a parallel contact directory. |
| Messaging | WhatsApp conversations, messages, templates, inbox UI, webhooks and realtime | Keep as a correspondence channel; add records for non-WhatsApp communication rather than duplicating messaging. |
| Pipelines and deals | `pipelines`, `pipeline_stages`, `deals`, pipeline UI | Evaluate for outreach opportunities. The present deal model is sales-oriented and may need additive fields or a separate artist outreach entity. |
| Notifications | `notifications`, assignment trigger, realtime listener and UI | Extend for new assignment, deadline, event, follow-up, and document events. Current notification type is only `conversation_assigned`. |
| Storage | Supabase Storage helpers and authenticated media proxy at `/api/media/...` | Reuse account-scoped path and private signed-access patterns; design a dedicated documents/audio bucket and metadata before upload UI. |
| AI | Bring-your-own-key configuration, encrypted key storage, OpenAI/Anthropic generation, context and usage logging | Reuse provider/config/security abstractions. Existing AI is conversation-focused; artist-workspace context and confirmation flows are new. |
| UI | Shared shadcn-style primitives, dashboard cards, responsive sidebar/header, toast, dialogs, tables | Extend these components and tokens rather than adding a UI dependency. |
| API | `requireRole`, typed auth errors, rate limits, validation helpers and route tests | Use these patterns for new server endpoints and mutations. |
| MCP / public API | Separate MCP server and scoped API-key-backed `/api/v1` routes | Keep isolated from the private UI; do not expose new artist data through them without explicit scope and authorization design. |

## 3. Database relationships

- `auth.users` is the identity source. `profiles.user_id` is unique and references it.
- `accounts` is the tenant/workspace. Each account has one `owner_user_id`; membership is represented by each user's `profiles.account_id` and `profiles.account_role`. Migration 017 documents one account membership per user and creates personal accounts for existing users.
- Existing CRM entities have `account_id` tenancy columns. Operational rows retain `user_id` where it denotes creator/owner. Related rows commonly inherit tenancy through a parent: `contact_tags` and custom values through contacts; `messages` through conversations; pipeline stages through pipelines; broadcast recipients through broadcasts.
- Contacts connect to tags, notes, custom fields, conversations, and deals. Existing `contacts.phone` is `NOT NULL`, so non-phone artist-industry contacts require deliberate additive schema handling.
- Conversations contain messages; conversation ownership/account scope comes from the conversation. Deals connect a pipeline, stage, contact, and optional conversation.
- Account-scoped invitations store a token hash, not the plaintext token. API keys are also hashed and scoped.
- Existing notifications are per-recipient and may reference a conversation/contact. They do not yet represent artist work events.
- Storage objects are separate from relational rows. The app uses `account-<uuid>/...` object prefixes; migration 069 makes `avatars`, `flow-media`, and `chat-media` private and the media route authorizes account ownership before issuing a short-lived signed redirect.

## 4. Authentication and authorization

- Browser data access uses `@supabase/ssr`'s browser client; server access uses the cookie-backed SSR client in `src/lib/supabase/server.ts`.
- `getCurrentAccount()` resolves the authenticated user, profile, account, and role. `requireRole()` enforces the existing `owner > admin > agent > viewer` hierarchy.
- Database RLS uses `is_account_member(account_id, min_role)` and table-specific policies. Current policies generally allow viewers to read, agents to write operational records, and admins to modify settings.
- The dashboard shell performs a client-side session check. At audit time, middleware protected a list of known dashboard paths only when both public Supabase settings existed and passed requests through otherwise. Phase 1 has since added a fail-closed 503 response for auth-dependent routes when the settings are absent. New private routes still need an explicit middleware entry or equivalent server-side guard.
- New artist-specific roles (`Artist`, `Manager`, `Assistant`, `Producer`, `Recording Engineer`, `External Collaborator`) are not the same as the current account role enum. UI-only role checks would be insufficient.
- `src/lib/artist-workspace/roles.ts` defines and tests the default mapping for new artist modules: account `owner`/`admin` → `manager`, `agent` → `assistant`, and `viewer` → `artist`. This does not change existing WACRM authorization. Producer, recording-engineer, and external-collaborator roles require explicit assignment; external collaborators still have no access until project-scoped RLS is implemented.
- External collaborators must only see explicitly shared projects/tasks. Simply adding them as a normal account member would grant access under many existing account-wide RLS policies. A separate project-membership authorization path is required for this role.

## 5. Existing integrations and operational constraints

- Supabase Auth, PostgreSQL, RLS, Realtime, Storage, and server-side signed media access.
- WhatsApp Cloud API/Meta webhooks, message templates, broadcasts, and account-level encrypted credentials.
- AI configuration supports OpenAI and Anthropic, with encrypted account-owned keys. An OpenAI-compatible provider helper exists; DeepSeek must only be used through explicitly configured compatible settings, not assumed as an existing provider.
- There is no first-party email, phone-call, or calendar integration found in the application source. The calendar should work without an external provider.
- CI validates lint, type-check, tests, build, and the MCP server type-check. Local commands are `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`.

## 6. Components to extend or replace

### Extend

- `src/components/layout/sidebar.tsx`, `header.tsx`, and `src/app/(dashboard)/dashboard-shell.tsx` for workspace navigation and responsive private-app chrome.
- `src/app/(dashboard)/dashboard/page.tsx` and `src/lib/dashboard/` query/card patterns for the operational overview; replace WACRM-specific dashboard metrics only when artist data is available.
- Existing contact detail/form/import and contact relationships for industry categories and relationship history.
- Pipelines/deals for outreach only if the schema maps cleanly; otherwise leave CRM sales semantics intact and add an artist opportunity model.
- Notification triggers, type model, realtime hooks, settings, and UI.
- Private storage path, upload helper, authorization and signed-media proxy.
- AI provider/config/context and account-scoped usage logging.

### Replace or retire

- `src/app/page.tsx` was a public music landing page and now redirects into the protected dashboard.
- `src/app/crm/page.tsx` is the protected management entry; after authentication it redirects to the existing protected dashboard routes.
- `src/app/music/` previously contained public release pages; legacy music routes now redirect to the workspace preview.
- `src/components/site/` contains marketing-site UI and should not be routed into the private application.
- Replace CRM-first navigation and WACRM-branded sidebar labels with the artist management information architecture, while preserving the underlying useful inbox, contacts, and settings capabilities.
- Keep public marketing pages, shop, and booking pages out of this project. A link to an unimplemented feature is not an acceptable substitute for a working route.

## 7. Proposed additive database changes

No migration was written or applied during the audit. Implementation has since drafted migration 071 for account-scoped artist projects, milestones, tasks, and task comments. It was validated against an isolated disposable PostgreSQL 14 instance but has not been applied to Supabase. Continue to prefer additive tables and constraints for:

- Artist profile/workspace settings, without inventing biography or personal facts.
- Projects, project memberships, milestones, activity, and task/project associations.
- Tasks, assignees, comments, subtasks, approvals, and activity history.
- Unified calendar events, participants, reminders, and recurrence metadata where supported.
- Songs, recording sessions, recording assets/versions, and approval state.
- Correspondence records for email/call/meeting/manual interactions while linking existing WhatsApp conversations.
- Outreach opportunities and follow-up state, reusing contacts and existing pipeline UI where appropriate.
- File metadata and contact/project associations, with object bytes in a private account-scoped bucket.
- Notification event types and links to the corresponding persisted records.

Every new tenant-owned row needs account scoping, suitable foreign keys/indexes, timestamps, RLS for each operation, and account-consistent relationship checks. Preserve existing applied migrations; do not reset or destructively alter the database. The default mapping for existing account roles is now defined and tested; specialist roles and external-collaborator access still require explicit design before writing their policies.

## 8. Security considerations

1. Make private routes fail closed and enforce auth on the server, not just in a client shell.
2. Keep the Supabase service-role key server-only; use the SSR client and RLS for ordinary user requests.
3. Use server and RLS authorization for every read/write. Include `WITH CHECK` as well as `USING` where relevant; prevent cross-account foreign-key references.
4. Do not give external collaborators broad account membership access. Authorize only explicitly shared projects/tasks and their explicitly shared files.
5. Keep contracts, recordings, and documents in private Storage buckets; verify ownership before signed download/preview and never put public object URLs in data rows.
6. Never send emails or outreach automatically without an explicit user action/approval. AI drafts and suggested changes must be reviewable before persistence or sending.
7. Respect account scope in AI retrieval, reports, notifications, and activity feeds. Do not include secrets or sensitive file contents in logs.
8. Use additive migrations only, test policies in migration CI, and never run production schema changes without explicit confirmation.
9. Preserve existing WhatsApp webhook authentication, encryption, rate limits, API scopes, and media authorization.

## 9. Implementation order

1. Phase 0 audit and project-specific instructions (this document).
2. Private entry route and server-enforced authentication; workspace shell and usable navigation.
3. Additive project/task/milestone schema, policies, APIs, UI, and verified CRUD.
4. Correspondence/outreach linked to existing contacts and WhatsApp conversations.
5. Unified calendar and conflict/reminder logic.
6. Song/session/recording asset workflows with private storage.
7. Contact relationship enhancements and centralized private files.
8. Artist-role and project-scoped external-collaborator security, verified in RLS.
9. AI assistant and notification/reminder automation, with user confirmation.
10. Data-backed analytics, comprehensive QA, and tracking updates.

## 10. Audit limits

- This review reads repository files and CI configuration only; it does not inspect a live Supabase project, verify which migrations have been applied, or inspect production data.
- Existing uncommitted changes are present, including changes to package files, `src/app/page.tsx`, `src/middleware.ts`, and new artist-site files/assets. They must be preserved unless a specific change is required by the private-portal request.
- Post-audit verification on 2026-12-21 confirmed migrations 001-070 are applied to the production project, the required CRM objects exist, all 37 public tables have RLS enabled, and the reported dashboard/agents/flows schema errors no longer appear.
