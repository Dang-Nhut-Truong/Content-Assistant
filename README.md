# Finnish Content Assistant

A web application for preparing Finnish social-media content for **manual** publishing:

1. Collect posts (caption, AI images, related article URL) from selected Facebook Pages
2. Translate captions into natural Finnish (AI, with human review)
3. Generate videos with Google Flow (manual-assisted workflow)
4. Translate / editorially adapt the related article into Finnish
5. Bundle video + Finnish caption + Finnish article + source links into a **content package**
6. Copy, download or export everything and publish by hand

> The app never publishes to Facebook or WordPress, never comments, and never scrapes Facebook.

## Tech stack

| Layer    | Technology |
|----------|------------|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS v4, React Router 7, TanStack Query, TipTap, Lucide |
| Backend  | Node.js, Express 5, TypeScript, Zod, Multer, Axios |
| Database | PostgreSQL 17 + Prisma ORM |
| AI       | Provider-independent: Anthropic Claude (default), OpenAI (or compatible), Google Gemini |

## Project structure

```
.
├── backend/                 Express API (TypeScript)
│   ├── prisma/              schema.prisma, migrations, seed
│   ├── scripts/             smoke-test.mjs (end-to-end API test)
│   └── src/
│       ├── config/          environment validation
│       ├── lib/             prisma client, media storage
│       ├── middleware/      auth, validation, uploads, error handling
│       ├── modules/         one folder per domain module
│       │   ├── ai/              provider abstraction + providers
│       │   ├── articles/        article manager + metadata extractor
│       │   ├── auth/
│       │   ├── collector/       posts, images, integrations, automatic collection runs (jobs/)
│       │   ├── content-package/ packages + ZIP export
│       │   ├── dashboard/
│       │   ├── settings/
│       │   ├── sources/
│       │   ├── translation/     caption & article translation, review
│       │   ├── video/           Google Flow workflow + prompt templates
│       │   └── workflow/        status engine + history
│       ├── utils/
│       ├── app.ts           Express app
│       └── server.ts        entry point
├── frontend/                React SPA
│   └── src/
│       ├── components/      ui/, layout/, media/, editor/
│       ├── hooks/           auth, settings, URL state
│       ├── layouts/         AppLayout (dark sidebar)
│       ├── lib/             formatting, status metadata, sanitizer
│       ├── pages/           one folder per module
│       ├── services/        API client
│       └── types/
├── extension/               FCA Collector Chrome extension (automatic collection)
├── scripts/                 local PostgreSQL, setup helpers
├── storage/                 uploaded images/videos (git-ignored)
├── docs/                    architecture, workflow, API
└── docker-compose.yml       optional PostgreSQL via Docker
```

## Quick start (Windows, macOS, Linux)

Requirements: **Node.js 20+** (22 recommended). PostgreSQL does **not** need to be installed — a local server is bundled for development.

```bash
npm install              # installs both workspaces + generates the Prisma client
npm run setup            # creates backend/.env with a random JWT secret
```

Edit `backend/.env`: set `ADMIN_EMAIL` / `ADMIN_PASSWORD`, and an AI key (see below).

```bash
# terminal 1 - database (keep it running)
npm run db:local

# terminal 2 - first time only
npm run db:deploy        # apply migrations
npm run db:seed          # create the admin user + starter prompt templates

# terminal 2 - start API (http://localhost:4000) + web app (http://localhost:5173)
npm run dev
```

Open **http://localhost:5173** and sign in with the admin credentials from `backend/.env`.

`npm run dev:all` starts the database, API and web app together in one terminal.

**Using an installed PostgreSQL (e.g. the Windows installer) instead:** skip `npm run db:local` and `dev:all`. Create the database once, then point `DATABASE_URL` at it, using your port and password:

```bash
psql -h localhost -p <port> -U postgres -c "CREATE DATABASE finnish_content ENCODING 'UTF8' TEMPLATE template0;"
# backend/.env
DATABASE_URL=postgresql://postgres:<password>@localhost:<port>/finnish_content?schema=public
```

Then run `npm run db:deploy`, `npm run db:seed` and `npm run dev`. The Windows service starts with the machine, so nothing else has to stay running. `docker compose up -d` works too. Any PostgreSQL 14+ database with UTF-8 encoding is fine.

### Production-style run

```bash
npm run build                    # builds backend (backend/dist) and frontend (frontend/dist)
npm start -w backend             # serves API + built frontend on http://localhost:PORT
```

Set `NODE_ENV=production` in `backend/.env` for a real deployment (secure cookies, CSP, compact logs).

Behind a reverse proxy with HTTPS, set `NODE_ENV=production` so session cookies are `Secure`.

## Environment variables (`backend/.env`)

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_SECRET` | yes | ≥ 32 random characters (generated by `npm run setup`) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `ADMIN_NAME` | seed | Initial admin account created by `npm run db:seed` |
| `PORT` | no | API port (default 4000) |
| `CORS_ORIGINS` | no | Allowed browser origins (default `http://localhost:5173`) |
| `SESSION_TTL_HOURS` | no | Login session length (default 168) |
| `STORAGE_DIR` | no | Media folder (default `storage/`) |
| `MAX_IMAGE_SIZE_MB`, `MAX_VIDEO_SIZE_MB` | no | Upload limits (15 / 500) |
| `AI_PROVIDER` | no | `anthropic` (default), `openai` or `gemini` |
| `AI_MODEL` | no | Override the provider's default model |
| `ANTHROPIC_API_KEY` | for Claude | Default model `claude-opus-5-5` |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL` | for OpenAI | Works with any OpenAI-compatible endpoint |
| `GEMINI_API_KEY` | for Gemini | Default model `gemini-2.5-pro` |
| `AI_TIMEOUT_MS` | no | Translation request timeout (default 180000) |
| `FACEBOOK_OEMBED_ACCESS_TOKEN` | no | Meta app token with *oEmbed Read* — enables official post previews |
| `GOOGLE_FLOW_URL` | no | Link used by the "Open Google Flow" buttons |

Without an AI key the app still works: the Settings page shows setup instructions, translation buttons are disabled, and Finnish texts can be written manually. A translation is never faked.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | API (watch mode) + Vite dev server |
| `npm run dev:all` | local database + API + web |
| `npm run db:local` | local PostgreSQL 17 (data in `.data/postgres`) |
| `npm run db:migrate` | create a new migration after schema changes |
| `npm run db:deploy` / `db:seed` / `db:studio` | apply migrations / seed / Prisma Studio |
| `npm run typecheck` | TypeScript check of both apps |
| `npm test` | backend unit tests |
| `npm run smoke` | end-to-end API test against a running API (cleans up after itself) |
| `npm run build` | production build |

## Daily workflow

1. **Sources** — add the Facebook Pages you follow.
2. **Collect posts** — paste a Page URL, choose how many posts, and the [Chrome extension](extension/README.md) collects caption, full-size images and the article link from the comments, then translates the captions. A single post can still be added by hand (**Manual** tab).
3. **Translation Manager** — translate the caption, edit, approve.
4. **Video Generator** — pick image + prompt, open Google Flow, generate, upload the MP4.
5. **Article Manager** — add the original article (respecting usage rights), translate, edit, approve.
6. **Content Packages** — build the package, copy caption/article, download the video, publish manually, mark completed.

More detail: [docs/WORKFLOW.md](docs/WORKFLOW.md) · [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/API.md](docs/API.md)
