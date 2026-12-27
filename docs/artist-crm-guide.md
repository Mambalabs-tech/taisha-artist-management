# Taisha Artist CRM — End-to-End Functions and Artist Project Management Guide

This document explains how the Taisha Artist Management CRM works from end to end: what each module does, how the modules connect, who can do what, and how the system operates as a project-management tool for an artist.

It is grounded in the current application routes, API handlers, validation rules, role predicates, and UI copy in this repository. Route-level details are included for maintainers; the workflow sections are written for day-to-day operators and managers.

---

## 1. The big picture

The application combines two connected operating layers under one account and one team:

1. **A WhatsApp-first CRM** for contacts, conversations, sales pipelines, broadcasts, automations, AI assistance, outreach history, and customer follow-up.
2. **An artist workspace / project-management layer** for projects, milestones, tasks, calendars, recording metadata and reviews, private files, outreach opportunities, accountability reporting, and read-only external collaboration.

Both layers share:

- The same **account** and tenant boundary.
- The same **team members** and authentication.
- The same **contacts**, **deals**, **projects**, and **WhatsApp inbox**.
- The same **notifications**, **reports**, **settings**, **Slack integration**, and **public API**.

The central operating object for an artist is the **project** (for example, an album, single, music video, tour, campaign, or partnership). Contacts, deals, tasks, milestones, calendar events, recording work, documents, and outreach records all attach back to that work.

```text
Contacts / WhatsApp conversations / Deals
                  │
                  ▼
          Outreach & follow-ups
                  │
                  ▼
Projects ──► Milestones ──► Tasks / Subtasks ──► Reviews & approvals
   │              │              │
   │              │              ├── Calendar events & reminders
   │              │              ├── Attachments & comments
   │              │              └── Activity history
   │              │
   ├──► Recording songs ──► Sessions ──► Versions ──► Review decisions
   ├──► Private files linked to contacts/projects
   ├──► Budget, dates, priority, status
   └──► Read-only external collaborator links
                  │
                  ▼
     Dashboard, reports, notifications, Slack
```

---

## 2. Access model: account roles and artist workspace roles

The CRM uses **two role layers**.

### 2.1 Account roles

These roles control account-wide access and settings:

| Account role | Intended meaning | Key capabilities |
| --- | --- | --- |
| `owner` | Account owner | Full control, transfer ownership, cannot be removed or have role edited, can leave only after transferring ownership |
| `admin` | Workspace administrator | Manage members, invitations, account settings, Slack connection, API keys, WhatsApp/templates, and operational data |
| `agent` | Day-to-day operator | Send messages and manage operational CRM data; no account-wide admin settings |
| `viewer` | Read-only account member | Read-only across CRM surfaces; cannot send or manage operational data |

Account-level safeguards are implemented through `requireRole(...)` and shared predicates in `src/lib/auth/roles.ts`.

### 2.2 Artist workspace roles

Every member also has an **artist workspace role**. New or unmapped members receive a default based on their account role:

| Account role | Default artist workspace role |
| --- | --- |
| `owner` / `admin` | `manager` |
| `agent` | `assistant` |
| `viewer` | `artist` |

Assignable artist workspace roles in **Settings → Team members** are `artist`, `assistant`, `producer`, and `recording_engineer`. `manager` is derived from owner/admin membership, and `external_collaborator` is used for project-scoped share access.

| Artist workspace role | Purpose |
| --- | --- |
| `manager` | Owns projects, funding/budget details, milestones, project sharing, and overall workspace planning |
| `assistant` | Runs day-to-day work: tasks, milestones, calendar, outreach, file management, and most recording operations |
| `artist` | Reviews recording versions, reads workspace work, downloads private files |
| `producer` | Creates songs and manages/reviews recording work |
| `recording_engineer` | Manages and reviews recording sessions and versions |
| `external_collaborator` | Read-only access to a single shared project, its details, milestones, and tasks |

### 2.3 Artist workspace permission matrix

| Capability | Manager | Assistant | Artist | Producer | Recording engineer | External collaborator |
| --- | :---: | :---: | :---: | :---: | :---: | :---: |
| Create/edit/archive/restore projects | Yes | No | No | No | No | No |
| Create/manage project collaborator links | Yes | No | No | No | No | No |
| Create/manage milestones, tasks, subtasks, comments, attachments, task reviews | Yes | Yes | No | No | No | No |
| Manage calendar events | Yes | Yes | No | No | No | No |
| Log outreach correspondence and manage follow-ups | Yes | Yes | No | No | No | No |
| Create songs | Yes | Yes | No | Yes | No | No |
| Manage recording sessions, versions, and recording edits | Yes | Yes | No | Yes | Yes | No |
| Review submitted recording versions | Yes | Yes | Yes | Yes | Yes | No |
| View and download private files | Yes | Yes | Yes | No | No | No |
| Upload and delete private files | Yes | Yes | No | No | No | No |
| View shop products | Yes | Yes | Yes | Yes | Yes | No |
| Manage shop products | Yes | Yes | No | No | No | No |
| View workspace projects/tasks/calendar/outreach/reports | Yes | Yes | Yes | Yes | Yes | Project-only, via share link |
| Connect Slack, map channels, change Slack settings | Account admin only | No | No | No | No | No |
| Manage team members, API keys, account settings | Account admin/owner only | No | No | No | No | No |

Notes:

- Permission checks are enforced on both UI and API routes; hiding a button is not the security boundary.
- External collaborators do not get account-wide membership. They accept a tokenized, expiring project share and see only that project's details, milestones, and tasks.
- Shared project pages display a **Shared read-only** indicator.
- A manager/assistant can complete tasks and an authorized reviewer can approve/request changes on recordings from Slack, but those actions re-check the mapped user's artist workspace role.

---

## 3. End-to-end CRM functions

### 3.1 Authentication, onboarding, and account access

- **Sign up / sign in / password reset** use Supabase Auth.
- Email confirmation and password-reset links return through `/auth/callback`.
- Team members are added through **Settings → Team members → Invite member**, which creates a one-time invite link with a selected account role, optional label, and expiry window.
- Pending invitations can be revoked before use.
- The invite redemption page is `/join/[token]`.
- Members can edit profile, avatar, display name, email, password, active sessions, and can sign out of all devices.
- Owners can transfer ownership to another member; non-owners can leave an account.
- The app is localized in **English, Portuguese, Spanish, and Korean** with locale dictionaries kept in parity.

### 3.2 Dashboard and operating overview

There are two dashboard surfaces:

#### Operational artist dashboard (`/dashboard`)

A real-time overview of the artist workspace, including:

- **KPI cards**: active projects, pending tasks, completed tasks, overdue tasks, upcoming sessions, pending correspondence, outreach opportunities.
- **Today's Schedule**: merges calendar events, recording sessions, and task deadlines into one daily agenda.
- **Task Overview**: my tasks, team tasks, urgent tasks, overdue tasks.
- **Active Projects**: project status, owner/manager, target date, and navigation into projects.
- **Upcoming Follow-ups**: pending outreach follow-ups with contact, opportunity, last communication, next follow-up, and priority.
- **Recent Activity**: recent project, task, correspondence, recording, and outreach changes.
- **Live behaviour**: subscribes to realtime database changes on artist workspace tables and falls back to polling. The dashboard API accepts a date window of up to **48 hours**.

#### Classic CRM dashboard (`/crm`)

The wider CRM overview for WhatsApp operations:

- Conversation and message-volume KPIs.
- Median first-reply time and reply queue.
- Pipeline value and open deals by stage.
- Team reply activity and presence.
- Campaign, broadcast, template, and automation status.
- Active/attention items such as unassigned conversations and failed messages.
- Setup checklist for a new workspace.

### 3.3 Contacts, tags, custom fields, and notes

**Contacts** are the shared identity record behind CRM and artist work.

- Create, edit, delete, bulk delete, search by name/phone/email, and filter by tag.
- Import contacts in bulk, including tag assignment; unknown tags are reported and skipped unless they already exist.
- Add internal notes to a contact.
- View activity history from the contact detail view.
- Apply colour-coded **tags** for segmentation.
- Define **custom fields** for structured data (for example, lead source or region).
- Start or continue a WhatsApp conversation from a contact.
- Send an approved WhatsApp template from a contact.
- Link contacts to calendar events, outreach records, files, deals, and conversations.

### 3.4 WhatsApp inbox

The inbox is the conversation layer for WhatsApp Business messaging.

- Conversation list with search and filters: all, unread, waiting for reply, unassigned, reply window closing, open, pending, closed.
- Message thread with text, templates, images, audio/voice notes, video, documents, stickers, locations, reactions, interactive button/list replies, and quoted replies.
- Assign or unassign conversations to teammates.
- Change conversation status between open, pending, and closed.
- Add/remove contact tags and internal notes directly from the conversation side panel.
- Send approved templates when the customer-service window is closed or to start a new conversation.
- Send quick replies and save reusable snippets.
- Use **Draft with AI** to generate a suggested response without sending it automatically.
- Configure AI auto-reply with a maximum auto-reply count, knowledge-base grounding, and human handoff to an unassigned queue or a specific teammate.
- Browser notifications for new customer messages while the app is open.
- Real-time message threads and unread indicators in the sidebar.

### 3.5 Pipelines and deals

- Create multiple pipelines with custom ordered stages.
- Create, edit, move, and manage deals across stages.
- Each deal can be linked to a contact, assigned to a teammate, linked to a conversation, and carry notes and a monetary value.
- Deal status is tracked as open/won/lost.
- Pipeline analytics show total open value in the account default currency.
- Outreach uses existing deals as **opportunities**, and calendar events can link to a deal.
- Deleting a pipeline archives its deals and cannot be undone.

### 3.6 Broadcasts

- Send bulk WhatsApp template messages to an audience.
- Choose from approved templates only.
- Audience options:
  - All contacts.
  - Filtered by tags, including excluded tags and country selection.
  - Filtered by custom-field rules.
  - CSV upload containing a `phone` column and optional `name`.
- Map template variables to contact fields or static values.
- Name the broadcast, review, and send or save as draft.
- Track recipient status, processing progress, and failed/skipped recipients.
- Resume stalled or partially failed broadcasts.
- Export recipient results as CSV.
- Live progress updates are shown while sending.

### 3.7 Automations

Automations are event-driven WhatsApp workflows.

**Triggers** include:

- New message received.
- First-ever inbound message from a buyer/contact.
- Keyword match (contains, whole word, exact; configurable case sensitivity).
- New contact created.
- Conversation assigned.
- Tag added.
- Time-based trigger using a cron expression or time.
- Interactive reply match by reply ID.

**Steps/actions** include:

- Send message.
- Send buttons.
- Send list.
- Send template.
- Add tag / remove tag.
- Assign conversation.
- Update contact field.
- Create deal.
- Wait.
- Condition / if-else branching.
- Send webhook.
- Close conversation.

Additional behaviours:

- Template quick-start library.
- Activate, deactivate, duplicate, delete, and view execution logs.
- Execution steps and branching are recorded per run.
- Waits can be resumed by a customer reply or time-based cron.
- The automation cron endpoint resumes due executions and cleans up stalled runs.

### 3.8 Flows

Flows are branching, button-driven WhatsApp conversation builders for menus, FAQs, qualification, and triage.

- Start from a template or a blank flow.
- Visual canvas and list views.
- Trigger by keyword, first inbound message, or manual only.
- Node types include:
  - Start.
  - Send message.
  - Send buttons (1–3).
  - Send list (up to 10 total rows across sections).
  - Send media (image, video, document, up to 16 MB in the builder).
  - Collect input into run variables.
  - Condition branches.
  - Set/add/remove tag.
  - Handoff to a human (with optional note and assignee).
  - End.
- Variables can be interpolated in downstream prompts and handoff notes.
- Validation prevents activation until issues are fixed.
- Flow statuses: draft, active, archived.
- Run logs show the 50 most recent runs, per-step events, captured variables, statuses (active, completed, handed off, timed out, paused, cancelled, failed), and reprompts.
- A cron endpoint marks stale runs as timed out.

### 3.9 AI agents, knowledge base, and AI usage

The **AI Agents** area has three tabs:

1. **Playground** — test replies as if you were a customer, using the configured knowledge base and handoff behaviour.
2. **Setup** — configure the AI provider, model, API key, optional embeddings key, business context/instructions, assistant toggle, auto-reply toggle, max auto-replies per conversation, and handoff target.
3. **Usage** — last N days of token usage, calls, auto-replies, drafts, per-model breakdown, and per-day tokens.

Knowledge base:

- Add, edit, delete, and reindex documents.
- Keyword search works without an embeddings key.
- Optional embeddings key enables semantic search.

Operational use:

- Inbox **Draft with AI** produces an editable draft; it does not send or store message content in usage logs.
- AI auto-reply answers inbound messages only when allowed, respects human assignment, and hands off after the configured limit.
- Slack `/taisha ask` and `/taisha suggest` use the workspace AI configuration in read-only mode.
- Provider keys are encrypted at rest and never shown again after saving.
- AI usage logging records counts and spend metadata, not message content.

### 3.10 Outreach and relationship follow-ups

Outreach is the **relationship history and reminder layer**. It does not send messages.

- **Opportunities** are existing pipeline deals.
- **Correspondence log** records an interaction with a contact:
  - Channel: email, phone call, meeting, in person, note, other.
  - Direction: inbound/received, outbound/sent, internal, not applicable.
  - Optional subject and summary.
  - Optional link to a deal and WhatsApp conversation.
  - Occurrence timestamp.
- **Follow-ups** plan a reminder for a contact, opportunity, or existing WhatsApp conversation:
  - Title, notes, priority (low/medium/high/urgent), due date/time.
  - Status: pending, completed, cancelled.
- Pending follow-ups surface on the operational dashboard and in reports.
- Nothing is sent automatically from the Outreach page; actual messaging happens in the Inbox, Broadcasts, Automations, or Flows.

### 3.11 Products and public shop

- Products are managed in the CRM and published to the public `/shop` page.
- Fields: name, description (up to 5,000 characters), price with up to two decimal places, three-letter currency, optional external purchase URL, optional image (JPEG/PNG/WebP/GIF, up to 5 MB), published/draft state.
- Draft products are hidden from the public shop; published products render with name, price, description, image, and buy/contact action.
- Only managers and assistants can create/edit/delete products; other workspace roles can view them read-only if permitted.
- The public artist site also includes the homepage and `/contact`; product checkout may hand off to an external URL.

### 3.12 Notifications

In-app notifications cover:

- Conversation assignment.
- Calendar event reminders.
- Task reminders and related artist workspace alerts where emitted by the workspace routines.

Notification page supports unread state, mark-one-read, mark-all-read, and a sidebar unread badge. The notification text helper supports both conversation assignment and `artist_calendar_reminder` types.

### 3.13 Reports

Reports provide artist-operations analytics across five areas:

- **Projects**: total, active, completed, cancelled; per-project task counts and completion percentages; active vs archived filter.
- **Tasks**: open, completed, overdue; per-task status, due date, project, assignee; archived and assignee filters.
- **Recordings**: submitted, approved, changes requested; per-version status and timestamps.
- **Calendar**: scheduled, today, cancelled; per-event status and project.
- **Notifications**: total, unread, and counts by notification type.

The overview API supports `range=7d|30d|90d` (default `30d`). Drill-down API routes expose project, task, recording, calendar, and notification detail payloads. The Reports page provides the overview cards and range selector.

### 3.14 Settings and workspace administration

Settings are grouped into:

- **Overview** — workspace setup status and shortcuts.
- **Account**: profile, login and security, appearance.
- **Workspace**: WhatsApp, Slack, templates, quick replies, inbox reply target, fields & tags, deals & currency, team members, API keys.
- **Agent setup / AI** — included in the AI configuration surface linked from agents/settings.

Key administrative controls:

- WhatsApp Business API credentials, webhook verification token, two-step PIN, registration status, API connection test, inbound media mirroring.
- Message templates: create/edit, submit to Meta, sync from Meta, monitor status/quality, delete local or remote.
- Quick replies: reusable text or saved interactive messages for the inbox composer.
- Inbox reply-time target: 1–1440 minutes.
- Deals default currency (3-letter account currency used for new deals and totals).
- Team roster with account role, artist workspace role, presence, online/away/offline, and invitation management.
- API keys with scopes, expiry, last-used information, revocation, and one-time secret display.

### 3.15 Slack integration

Slack turns the workspace into a collaborative operations surface.

**Connection and administration**

- OAuth install initiated by an account admin from **Settings → Slack**.
- Connection status, team/app/bot IDs, connected timestamp, last error, notification toggle, AI assistant toggle, channel mappings, delivery history, and inbound webhook URL are shown.
- Admin-only operations: connect, disconnect, change settings, add/remove channel mappings.
- OAuth state is stored server-side and validated against account and user; bot tokens are stored encrypted and excluded from client grants.
- Inbound Slack events and interactive actions verify Slack signatures.

**Channel mappings**

Notification categories that can be routed to mapped channels:

- `task_created`
- `task_status_changed`
- `task_due`
- `task_commented`
- `project_created`
- `milestone_created`
- `recording_submitted`
- `recording_reviewed`
- `recording_review_reminder`
- `calendar_created`
- `calendar_reminder`
- `system_alert`
- `artist_daily_briefing`

**Delivered value**

- Task, project, recording, calendar, and system notifications posted to Slack with action buttons and deep links back to Taisha.
- Daily Slack briefing summarizing projects, tasks, calendar events, and recording work.
- Task due reminders and recording review reminders via cron jobs.
- Slash command `/taisha`:
  - `/taisha tasks`
  - `/taisha recordings`
  - `/taisha ask <question>`
  - `/taisha suggest`
  - `/taisha help`
- Interactive Slack actions:
  - Complete a task (requires manager/assistant workspace role).
  - Approve a recording version (requires review permission).
  - Request changes on a recording version (requires review permission).
- Slack users must be mapped to an active Taisha workspace member; unmapped users get an ephemeral help message.

### 3.16 Public API and outbound webhooks

- API keys are account-scoped and shown once; only a SHA-256 hash is stored.
- Scopes: `messages:send`, `messages:read`, `contacts:read`, `contacts:write`, `conversations:read`, `broadcasts:send`, `webhooks:manage`.
- A key with no scopes can still call `GET /api/v1/me` to verify authentication.
- Rate limit: 120 requests per minute per key (in-memory, per process).
- Endpoints cover `/api/v1/me`, messages, contacts, conversations, broadcasts, and outbound webhook registrations.
- API responses use a `{ data }` / `{ error: { code, message } }` envelope.
- Outbound webhooks notify external systems about CRM events.
- The public API is documented separately in `docs/public-api.md`.

---

## 4. Artist project management: the end-to-end life of a project

### 4.1 Stage 1 — Intake and setup

A manager creates a project from **Projects → New project**.

Project fields:

- Title.
- Description.
- Project type: album, EP, single, music video, tour, campaign, partnership, other.
- Status: planning, active, on hold, completed, cancelled.
- Priority: low, medium, high, urgent.
- Start date and target date.
- Budget amount and currency.
- Manager ownership and archive state.

A project is private to the artist workspace. Projects can be edited, archived, restored, and — for active projects — shared read-only with external collaborators.

### 4.2 Stage 2 — Plan the milestones

Inside a project, a manager or assistant creates **milestones** with:

- Title and description.
- Due date.
- Status: pending, in progress, completed, blocked.

Milestones give the project its major checkpoints: pre-production complete, tracking complete, mixes approved, artwork ready, campaign launch, release day, tour leg complete, and so on.

### 4.3 Stage 3 — Break work into tasks and subtasks

Tasks can be created from the global **Tasks** page or inside a project.

Task fields:

- Title and description.
- Project (required; project must be active and not archived).
- Milestone (optional).
- Parent task (for subtasks).
- Assignee.
- Status: backlog, todo, in progress, under review, completed, cancelled.
- Priority: low, medium, high, urgent.
- Start date/time and due date/time.
- Estimate in minutes.
- Creator.

Task views:

- **Kanban** by status.
- **List** with filters for search, project, assignee.
- **Calendar** by due date; unscheduled tasks are called out.
- **My tasks**.
- **Team tasks**.
- **Overdue**.
- Archived project indicator and filters.

Task detail workflow:

- Edit task fields.
- Add subtasks.
- Add comments.
- Upload and download attachments (PDF, Office docs, text/CSV, images; up to **16 MB**).
- Submit for review with an optional reviewer.
- Approve the task or request a revision with a decision note.
- View full activity history: created, updated, status/priority/project/date/estimate changes, assignment changes, comments, attachments, review submissions, approvals, revision requests, archive, and restore.
- Archive and restore tasks.
- Due reminders and task reminder cron jobs.

Realtime refresh keeps task lists and detail dialogs current; polling acts as a fallback.

### 4.4 Stage 4 — Schedule sessions and deadlines

The **Calendar** page handles one-time events across the workspace.

Event fields:

- Title and description.
- Event type: meeting, rehearsal, recording, interview, performance, release, travel, deadline, other.
- Start and end timestamps.
- Location.
- Optional linked contact, project, and deal.
- Optional in-app reminder: 5 minutes, 15 minutes, 30 minutes, 1 hour, or 1 day before.
- Status: scheduled or cancelled.

Scheduling rules:

- Before saving, the system checks for overlapping scheduled events in the account.
- If an overlap exists, the user must explicitly confirm **Save despite conflict**.
- Events can be cancelled and restored.
- Calendar reminders become in-app notifications through the calendar reminders cron job.
- Calendar events appear on the operational dashboard's Today's Schedule and in reports.

### 4.5 Stage 5 — Recording workflow (metadata and review only)

The **Recordings** module tracks the creative/recording pipeline without storing audio files.

**Songs**

- Title, notes, optional related project.
- Status: writing, pre-production, recording, mixing, mastering, completed, archived.

**Sessions**

- Linked to a song.
- Title, session type (writing, rehearsal, recording, mixing, mastering, other).
- Optional start/end time and location.
- Notes.
- Status: planned, in progress, completed, cancelled.

**Versions**

- Linked to a song and optionally a session.
- Label (for example, "Mix 2").
- Notes.
- Status: draft, submitted (awaiting review), approved, changes requested.

**Review workflow**

- Managers, assistants, producers, and recording engineers can create/manage recording records as permitted.
- A version is submitted for review.
- Eligible reviewers approve it or request changes.
- Every decision writes review history with reviewer, note, and timestamp.
- Review decisions are reflected on the operational dashboard and reports.
- Slack notifications and review reminders can alert reviewers and accept approve/request-changes actions.

Important limitation: **audio files are not uploaded or stored in this module**. It is a tracking, accountability, and review-state system for recording work; the actual audio remains in the team's chosen storage/DAM.

### 4.6 Stage 6 — Private documents

The **Files** page stores private workspace documents linked to a contact and/or project.

- Allowed types: PDF, DOC/DOCX, XLS/XLSX, PPT/PPTX, RTF, TXT, CSV, JPG/JPEG, PNG, WEBP.
- Maximum size: 16 MiB.
- Files are stored in private account storage; download happens through an authenticated download route.
- Managers and assistants upload and delete; managers, assistants, and artists can view and download.
- Use files for contracts, riders, release plans, artwork briefs, budgets, lyric sheets, press kits, and approval documents.

### 4.7 Stage 7 — Relationship management and outreach

While project work is happening, the team manages the people around it:

- Contacts capture collaborators, venues, promoters, press, playlist curators, sponsors, and partners.
- WhatsApp inbox manages live conversations.
- Deals track opportunities such as partnerships, sync licensing, bookings, or sponsorship.
- Outreach logs what actually happened (email, call, meeting, note) and schedules follow-ups with priority and due dates.
- Follow-ups appear on the dashboard and can be linked to deals or conversations.

### 4.8 Stage 8 — External collaboration

A manager can generate a share link for a project from the project detail page.

- Shares are labelled, tokenized, expire after 7 days, and can be revoked.
- The recipient opens `/collaborate/[token]`, sees the project title and read-only notice, and signs in or creates an account to accept.
- Once accepted, access is limited to that project's details, milestones, and tasks.
- Share statuses: pending, accepted, expired, revoked.
- External collaborators do not receive account-wide access to contacts, inbox, files, recordings, outreach, reports, or settings.
- Accepted shares make the project read-only for the collaborator and are shown as shared/read-only in the project UI.

### 4.9 Stage 9 — Reporting, review, and closure

The operational dashboard and reports give managers a live control view:

- Project status distribution and completion trends.
- Task throughput, open work, overdue work, and per-project completion.
- Recording versions awaiting review and approval outcomes.
- Upcoming/today calendar load.
- Pending outreach follow-ups and recent relationship activity.
- Notification and Slack delivery status where configured.
- Daily Slack briefings and reminder jobs keep the team aligned without manual check-ins.

When work finishes, the manager marks the project completed (or cancelled), archives stale projects/tasks to keep active views clean, and retains history for reporting and audit.

---

## 5. How the CRM acts as the artist's project-management system

| Project-management discipline | How the CRM implements it |
| --- | --- |
| Portfolio and project intake | Projects with type, status, priority, dates, budget, manager, archive |
| Work breakdown structure | Milestones → tasks → subtasks with estimates and parent links |
| Scheduling | Project dates, milestones due dates, task start/due dates, calendar events, recording sessions, reminders |
| Resource and responsibility assignment | Project manager, task assignee, reviewer, recording reviewer, conversation assignee, deal owner |
| Workflow and status tracking | Project status, milestone status, task status, recording/session/version status, follow-up status, deal status |
| Quality gate and approvals | Task submit/approve/request revision, recording submit/approve/changes requested, review notes and history |
| Collaboration and communication | Task comments, attachments, WhatsApp inbox, outreach correspondence, Slack notifications/actions, daily briefings |
| Document control | Private files linked to projects/contacts; task attachments; 16 MiB limit; role-gated download |
| Risk and blockers | Blocked milestone status, overdue task view, urgent/high priority, dashboard attention, calendar conflict detection |
| Budget tracking | Project budget amount and currency; deal values and pipeline totals; account default currency |
| Stakeholder management | Contacts, tags, custom fields, deals/opportunities, follow-ups, correspondence history |
| Reporting and governance | Operational dashboard, classic CRM dashboard, reports across five domains, activity history, Slack delivery history, API/audit controls |
| External accountability | Expiring read-only project share links for collaborators |
| Automation and cadence | Recurring reminders, daily Slack briefings, due-date reminders, recording review reminders |

### What it intentionally is not

- **Not an audio file manager**: the Recordings module tracks songs, sessions, versions, and review decisions only; audio is not uploaded there.
- **Not an outbound email/outreach sender**: the Outreach module logs correspondence and follow-ups; it does not send the correspondence itself. Actual messaging happens through WhatsApp (Inbox, Broadcasts, Automations, Flows) or external channels.
- **Not a full accounting system**: project budgets and deal values exist, but expenses, invoices, payouts, and ledger reconciliation are not part of this application.
- **Not a public project portal**: external collaboration is read-only, tokenized, and project-scoped.

---

## 6. Practical operating cadence

### Daily

- Open **Dashboard** to review Today's Schedule, overdue/urgent tasks, active projects, and upcoming follow-ups.
- Work from **Tasks → My tasks / Overdue** or the Kanban board.
- Clear **Inbox** unassigned/waiting-for-reply conversations.
- Check **Notifications** and Slack daily briefing/reminders.

### Weekly

- Review **Reports** for project progress, overdue tasks, recording review queue, and calendar load.
- Update project statuses and milestone statuses.
- Review pipeline open deals and outreach follow-ups.
- Check Slack mapping/delivery history if notifications are missing.

### Per release / project

1. Manager creates the project with dates, type, priority, and budget.
2. Manager and assistant create milestones.
3. Break milestones into tasks and assign owners.
4. Schedule key events and sessions in Calendar and Recordings.
5. Log and follow up with partners/curators/press in Outreach and Pipelines.
6. Upload contracts, briefs, and artwork docs in Files.
7. Run task reviews and recording version reviews.
8. Share read-only links with external collaborators where needed.
9. Track progress on Dashboard/Reports and close or archive when complete.

### Administrative

- Admins maintain team members, account role and artist workspace role, invitations, Slack, WhatsApp, templates, API keys, and workspace defaults.
- Review active sessions and API keys periodically; revoke stale keys and expired invitations.
- Keep Slack channel mappings aligned to team channels.

---

## 7. Scheduled jobs, reminders, and realtime behaviour

The app does not bundle an internal scheduler; external cron calls the protected jobs with the `x-cron-secret` header matching `AUTOMATION_CRON_SECRET`.

| Job endpoint | Purpose |
| --- | --- |
| `/api/automations/cron` | Resume due automation executions and clean up stalled runs |
| `/api/flows/cron` | Mark stale flow runs as timed out |
| `/api/artist/calendar/reminders/cron` | Create in-app notifications for due calendar reminders |
| `/api/artist/tasks/reminders/cron` | Create task reminders via database RPC |
| `/api/artist/tasks/due-reminders/cron` | Send Slack reminders for tasks due within 24 hours |
| `/api/artist/recordings/review-reminders/cron` | Send Slack reminders for recording versions awaiting review |
| `/api/slack/briefing/cron` | Send daily Slack briefings to connected accounts |

Operational notes:

- Reminder jobs return `503` when required configuration or the service-role key is missing, `401` for an incorrect secret, and `500` on processing failure.
- Reminder endpoints are idempotent per account/resource/day where implemented.
- The dashboard and task screens use Supabase realtime subscriptions with polling fallback; the operational dashboard API is capped at a 48-hour query window.
- `docs/automations-and-cron.md` contains deployment-level cron setup details.

---

## 8. Data boundaries, privacy, and security model

- **Tenant isolation**: records are account-scoped and protected by Supabase row-level security plus server-side account resolution.
- **Authoritative permission checks**: API routes call role/permission helpers and reject out-of-role actions with `403`, even if a UI element is bypassed.
- **Server-only secrets**: service-role keys, Slack bot tokens, AI provider keys, WhatsApp credentials, and cron secrets are server-side only. Slack OAuth state and token-bearing operations use service-role access only after explicit role checks.
- **Encrypted at rest**: AI provider keys use AES-256-GCM; Slack tokens are encrypted and excluded from client grants.
- **Private files**: account-private storage with authenticated download routes, MIME/extension allow-list, and 16 MiB limit.
- **Public exposure**: only published shop products and the public site are public. Project share links are expiring, hash-stored tokens with explicit accept/revoke states.
- **Slack verification**: inbound Slack events, commands, and actions verify signatures and reject oversized or unsigned payloads. Interactive actions check the mapped member's workspace role.
- **API keys**: hashed at rest, shown once, scoped, revocable, rate-limited per key.
- **Locale dictionaries**: four locales (`en`, `pt`, `es`, `ko`) kept in key and ICU-placeholder parity.

---

## 9. Page and route map

### Workspace pages

| Path | Function |
| --- | --- |
| `/dashboard` | Operational artist dashboard |
| `/crm` | Classic CRM overview dashboard |
| `/inbox` | WhatsApp conversations |
| `/notifications` | In-app notifications and reminders |
| `/contacts` | Contacts, tags, notes, import/export |
| `/projects` | Project list, create/edit/archive/restore |
| `/projects/[id]` | Project detail, milestones, tasks, share links |
| `/tasks` | Global tasks (Kanban/list/calendar/my/team/overdue) |
| `/calendar` | Events, conflicts, reminders |
| `/outreach` | Opportunities, correspondence log, follow-ups |
| `/recordings` | Songs, sessions, versions, review history |
| `/files` | Private workspace files |
| `/products` | Shop product management |
| `/pipelines` | Deals and pipeline stages |
| `/broadcasts` | Bulk WhatsApp template campaigns |
| `/automations` | Event-driven WhatsApp automations + logs |
| `/flows` | Branching WhatsApp flows + run logs |
| `/agents` | AI playground, setup, usage |
| `/reports` | Artist operations reporting |
| `/settings` | Account, workspace, team, API, integrations |
| `/collaborate/[token]` | Read-only project share acceptance |
| `/join/[token]` | Team invitation acceptance |

### Public pages

| Path | Function |
| --- | --- |
| `/` | Public artist homepage |
| `/shop` | Published shop products |
| `/contact` | Public contact page |
| `/login`, `/signup`, `/forgot-password`, `/reset-password` | Authentication |

### API domains

- `/api/account/*` — profile/account, members, invitations, ownership transfer, leave account, API keys.
- `/api/artist/*` — projects, milestones, tasks, comments, attachments, reviews, calendar, recordings, files, outreach, dashboard, collaborator shares.
- `/api/contacts/*`, `/api/whatsapp/*`, `/api/quick-replies/*` — contact tags, WhatsApp send/webhook/config/media, templates, broadcasts, and reusable quick replies.
- `/api/ai/*` — config, knowledge base, draft, auto-reply, playground, test, usage.
- `/api/automations/*`, `/api/flows/*` — builders, runs, cron.
- `/api/reports/*` — overview and domain drill-downs.
- `/api/slack/*` — OAuth connect/callback, connections, settings, channels, deliveries, events, commands, actions, cron briefings.
- `/api/shop/products/*` — shop CRUD.
- `/api/v1/*` — scoped public API and outbound webhooks.

---

## 10. Quick setup checklist for an admin

1. Configure **WhatsApp** credentials, webhook URL/verify token, registration, and inbound media preference.
2. Create/approve **message templates** and sync templates from Meta.
3. Invite the team and set each member's account role and artist workspace role.
4. Create **tags**, **custom fields**, and default **currency**.
5. Configure **pipelines** and stages.
6. Configure **AI provider/key**, knowledge base, assistant/auto-reply behaviour, and handoff target.
7. Connect **Slack**, map channels to notification categories, enable notifications and/or AI assistant, and paste the inbound webhook into Slack.
8. Create **API keys** only for required scopes.
9. Configure the external scheduler for the cron endpoints in Section 7.
10. Create the first **projects**, milestones, tasks, and calendar events; upload key documents; log initial correspondence and follow-ups.
