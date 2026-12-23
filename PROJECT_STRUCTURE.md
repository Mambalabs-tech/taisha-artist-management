# Project Structure

```text
taisha-artist-management/
├── .github/
│   ├── ISSUE_TEMPLATE/
│   ├── assets/
│   └── workflows/
├── docs/
├── mcp-server/
│   ├── src/
│   │   ├── tools/
│   │   │   ├── broadcast.ts
│   │   │   ├── index.ts
│   │   │   ├── read.ts
│   │   │   ├── shared.ts
│   │   │   └── write.ts
│   │   ├── client.ts
│   │   ├── config.ts
│   │   └── index.ts
│   ├── glama.json
│   ├── package.json
│   ├── server.json
│   └── tsconfig.json
├── messages/
│   ├── en.json
│   ├── es.json
│   ├── ko.json
│   └── pt.json
├── public/
├── scripts/
│   ├── reencrypt-secrets.mts
│   └── require-node.mjs
├── src/
│   ├── app/
│   │   ├── (auth)/
│   │   │   ├── forgot-password/
│   │   │   ├── login/
│   │   │   ├── reset-password/
│   │   │   └── signup/
│   │   ├── (dashboard)/
│   │   │   ├── agents/
│   │   │   ├── automations/
│   │   │   ├── broadcasts/
│   │   │   ├── contacts/
│   │   │   ├── dashboard/
│   │   │   ├── flows/
│   │   │   ├── inbox/
│   │   │   ├── notifications/
│   │   │   ├── pipelines/
│   │   │   ├── projects/
│   │   │   └── settings/
│   │   ├── api/
│   │   │   ├── account/
│   │   │   ├── ai/
│   │   │   ├── artist/
│   │   │   ├── automations/
│   │   │   ├── contacts/
│   │   │   ├── flows/
│   │   │   ├── invitations/
│   │   │   ├── media/
│   │   │   ├── quick-replies/
│   │   │   ├── v1/
│   │   │   └── whatsapp/
│   │   ├── auth/
│   │   ├── crm/
│   │   │   └── page.tsx
│   │   ├── join/
│   │   ├── music/
│   │   ├── layout.tsx
│   │   └── page.tsx
│   ├── components/
│   │   ├── agents/
│   │   ├── auth/
│   │   ├── artist-workspace/
│   │   ├── automations/
│   │   ├── broadcasts/
│   │   ├── contacts/
│   │   ├── dashboard/
│   │   ├── flows/
│   │   ├── inbox/
│   │   ├── interactive/
│   │   ├── layout/
│   │   ├── notifications/
│   │   ├── pipelines/
│   │   ├── presence/
│   │   ├── settings/
│   │   └── ui/
│   ├── hooks/
│   ├── i18n/
│   ├── lib/
│   │   ├── ai/
│   │   ├── api/
│   │   ├── api-keys/
│   │   ├── auth/
│   │   ├── automations/
│   │   ├── contacts/
│   │   ├── conversations/
│   │   ├── dashboard/
│   │   └── flows/
│   └── types/
├── supabase/
│   ├── ci/
│   ├── migrations/
│   └── config.toml
├── .env.example
├── .gitignore
├── Dockerfile
├── docker-compose.yml
├── eslint.config.mjs
├── next.config.ts
├── package.json
├── package-lock.json
├── postcss.config.mjs
├── tsconfig.json
└── vitest.config.ts
```

## Separate public website

The public artist website is a standalone project at `../taisha-artist-website/`. Its root redirects to `/music`, making the Music page the homepage; `/shop` and `/contact` remain public routes. It does not expose a link to the private management app.

## Main areas

- `src/app/` — Next.js App Router pages, layouts, route handlers, authentication, and API endpoints for the private management app. `/` redirects to the protected dashboard; `/crm` is the protected management entry.
- `src/components/` — Feature-specific React components and reusable UI primitives.
- `src/hooks/` — Shared React hooks for authentication, media, presence, notifications, and realtime updates.
- `src/i18n/` — Internationalization request configuration and locale utilities.
- `src/lib/` — Server/client domain logic, integrations, validation, and testable helpers.
- `supabase/` — PostgreSQL schema migrations and CI database verification scripts.
- `mcp-server/` — Standalone Model Context Protocol server for read and write CRM operations.
- `docs/` — Setup, deployment, authentication, API, and troubleshooting documentation.
- `messages/` — Translated application strings.
- `public/` — Static assets served by Next.js.
