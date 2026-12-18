# Architecture

## Overview

```
Browser (React SPA)  ──/api, /media──▶  Express API  ──Prisma──▶  PostgreSQL
                                           │
                                           ├── storage/ (images, videos on disk)
                                           ├── AI provider (Anthropic / OpenAI / Gemini)
                                           └── public article pages (metadata extraction)
```

- In development Vite (port 5173) proxies `/api` and `/media` to the API (port 4000), so the browser only talks to one origin.
- In production the API also serves `frontend/dist`, so one Node process runs everything.

## Backend modules

Each module in `backend/src/modules/<name>/` has `*.routes.ts` (HTTP), `*.service.ts` (business logic) and `*.schema.ts` (Zod validation). Routes never talk to Prisma directly.

| Module | Responsibility |
|---|---|
| `auth` | Login/logout, session cookie (JWT, httpOnly, SameSite=Strict), password change |
| `sources` | Facebook Page CRUD, duplicate detection by normalised URL |
| `collector` | Posts, image uploads, URL preview, pluggable **collector integrations** |
| `ai` | `AiProvider` interface + Anthropic (official SDK), OpenAI, Gemini implementations |
| `translation` | Caption/article translation, versions, edit/approve/reject, manual captions |
| `video` | Prompt templates, Google Flow generation records, video upload/selection/download |
| `articles` | Article editor data, usage permission, metadata/text extraction (SSRF-guarded) |
| `content-package` | Readiness checks, snapshot build, completion, ZIP export |
| `workflow` | Status derivation engine and the history log |
| `dashboard`, `settings` | Aggregated statistics; non-secret configuration status |

## Workflow status engine

Work on a post happens on independent **tracks**: caption, video, article, package. Each track has its own status column (`captionStatus`, `GeneratedVideo.status`, `Article.status`, `ContentPackage.status`). The headline `ContentPost.status` is **derived** (`workflow.status.ts → deriveStatus`) after every operation:

```
COLLECTED → CAPTION_TRANSLATION_PENDING → CAPTION_TRANSLATED → VIDEO_PENDING → VIDEO_READY
          → ARTICLE_PENDING → ARTICLE_TRANSLATED → ARTICLE_APPROVED → PACKAGE_READY → COMPLETED
FAILED = the first unfinished track has failed (retry that step)
```

Consequences:

- Each operation is independently retryable — retrying simply re-runs one track.
- A failure never destroys completed work: a failed re-translation keeps the approved caption; a failed video generation keeps earlier ready videos.
- Every status change is written to `WorkflowHistory` together with the operation that caused it.

## Data model

See `backend/prisma/schema.prisma`. Highlights:

- Original and translated content are stored separately (`ContentPost.originalCaption` vs `finalCaption`; `Article.original*` vs `finnish*`).
- `Translation` rows are immutable attempts (`version` per post + kind) — the translation history. Edits go to `editedText`/`editedTitle`.
- Multiple images (`ContentImage`) and multiple generated videos (`GeneratedVideo`, one `isSelected`) per post.
- `ContentPackage` stores a **snapshot** of the approved texts; the UI flags it as outdated if the approved sources change later.
- Unique constraints: source URL, post URL, image/video storage path, translation `(postId, kind, version)`.
- Media is stored on disk under `storage/images|videos/<yyyy>/<mm>/<uuid>.<ext>`; the database stores only paths.

## AI provider abstraction

`modules/ai/ai.types.ts` defines `AiProvider.generateJson(request, model)`. Every translation asks for a JSON object with a fixed schema (structured output where the provider supports it), which is parsed and validated. If the provider is not configured or fails, an `AiError` is thrown and surfaced to the user — no placeholder text is ever stored as a translation. Switching provider = changing `AI_PROVIDER` (+ key) in `.env`.

## Collector integrations

`modules/collector/integrations/` holds authorised data sources behind a small interface (`isAvailable`, optional `preview`). Shipped:

- `manual` — browser-assisted collection (the user opens Facebook, copies the caption, uploads images; optional bookmarklet sends URL + selected text).
- `facebook-oembed` — official Meta oEmbed preview, enabled only with `FACEBOOK_OEMBED_ACCESS_TOKEN`.

New integrations (e.g. Graph API for Pages you manage) can be added without touching the rest of the module.

## Automatic collection (Chrome extension)

Facebook shows Page posts only to logged-in users, so the server cannot fetch them. Automatic collection therefore runs in the user's own browser:

1. The app creates a `CollectJob` (`modules/collector/jobs/`) with a random one-off token (only its SHA-256 is stored) and hands `{ jobId, token, pageUrl, count }` to the extension through `window.postMessage` (`extension/bridge.js`, localhost only).
2. `extension/background.js` opens the Page, scrolls with `facebook.js` until `/ext/jobs/:id/filter` reports enough posts that were not collected before, then opens each post and its photo pages.
3. Each post is uploaded to `/ext/jobs/:id/posts` and stored through the normal `createPost` path (magic-byte image checks, article draft, workflow history). The Finnish caption translation is queued in the background, one at a time, only when an AI provider is configured.
4. The app polls `/collector/jobs`. Runs the extension never starts expire after 2 minutes; runs that go silent expire after 10 minutes.

The extension uses the session the user already has. It never reads cookies, never logs in, never bypasses a CAPTCHA and never posts, likes or comments. Facebook's markup changes often, so all page-reading code lives in `extension/facebook.js`.

## Google Flow

Google Flow has no public API. The `video` module records a "generation" (image + prompt, status `GENERATING`), the user generates in Flow and uploads the MP4 (status `READY`). All Flow-specific logic is isolated in `video.service.ts` so a future API integration can replace the manual step.

## Security

- Session JWT in an httpOnly, SameSite=Strict cookie (Secure in production); all `/api` routes except login/health and all `/media` files require it. Login is rate-limited.
- Zod validation on every input; Prisma prevents SQL injection.
- Uploads: size limits, stored in a temp folder, **real type detected from magic bytes** (client MIME/extension ignored), random file names, path-traversal guard.
- Article extraction only fetches public http(s) pages, blocks private/loopback addresses (SSRF), and enforces size/time limits. Full text is only extracted after the editor confirms usage permission.
- Rendered article HTML is sanitised with DOMPurify; Helmet sets security headers (CSP in production).
- Secrets live only in `backend/.env` (git-ignored); the Settings API reports *whether* keys are set, never their values.
