# Taisha Adika Artist Management Workspace

## Product constraints

- This repository is a private, authenticated artist-operations workspace built on the existing WACRM application.
- Do not add public marketing, music, shop, or booking pages to this application.
- Preserve useful WACRM functionality (contacts, WhatsApp inbox, pipelines, notifications, and settings) while adapting its UI and data model.
- Do not invent artist biography, achievements, contact details, production records, or other personal information. Do not seed fake production data.

## Data and authorization

- Use the existing Supabase account/workspace model and `account_id` tenancy. Read the current schema and latest migrations before designing data changes.
- Add database changes through new additive migrations only. Never edit an already-applied migration, reset a database, or make production changes without explicit confirmation.
- Enable RLS on every new tenant-owned table. Enforce authorization in server handlers and RLS; frontend visibility is not an access boundary.
- Use `getCurrentAccount()` / `requireRole()` for server-side user context and the SSR Supabase client for user requests. Keep service-role access server-only and narrowly scoped.
- Existing account roles (`owner`, `admin`, `agent`, `viewer`) are not equivalent to artist workspace roles. Design and test the role mapping before writing policies.
- External collaborators must not receive general account-wide access. Require explicit project/task sharing and enforce it in RLS for records and files.
- Store private files in account-scoped private Storage. Use authenticated ownership checks and signed access; never expose storage credentials or public document URLs.
- Preserve encryption, WhatsApp webhook verification, API-key scope checks, and existing account-isolation behavior.

## Product behavior

- All project, task, correspondence, outreach, calendar, recording, and file operations must persist to the database.
- Do not add buttons that have no working behavior. Use truthful empty states rather than fabricated records.
- Never send outreach or AI-generated correspondence automatically. Require an explicit user action for sending and confirmation before AI-suggested changes are persisted.
- Keep the calendar usable without an external integration. Respect user/account permissions in reports, notifications, and AI context.

## Engineering practices

- Inspect existing code and reuse established components, validation, error handling, localization, and tests before adding abstractions or dependencies.
- Keep application strings in `messages/` and preserve supported locales (`en`, `es`, `ko`, `pt`).
- For each focused change, run the smallest relevant tests plus `npm run typecheck` and `npm run lint` when practical. Run `npm test` and `npm run build` for phase-level verification.
- Test unauthorized access and account isolation for every new data path. Do not claim a live database or deployment was verified unless it was actually checked.
- Update `IMPLEMENTATION_STATUS.md`, `DATABASE_CHANGES.md`, and `KNOWN_ISSUES.md` as phases progress.
