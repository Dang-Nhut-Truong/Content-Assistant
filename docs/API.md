# API reference

Base URL: `/api`. All endpoints except `POST /auth/login` and `GET /health` require the session cookie. Errors use the shape `{ "error": { "code", "message", "details?" } }`. List endpoints accept `page` / `pageSize` and return `{ items, total, page, pageSize, totalPages }`.

## Auth
| Method | Path | Body / notes |
|---|---|---|
| POST | `/auth/login` | `{ email, password }` → sets cookie |
| POST | `/auth/logout` | |
| GET | `/auth/me` | current user |
| POST | `/auth/change-password` | `{ currentPassword, newPassword }` |

## Sources
| GET `/sources?search&active` | POST `/sources` `{ name, url, description?, isActive? }` | GET/PATCH/DELETE `/sources/:id` |
|---|---|---|

## Posts & collector
| Method | Path | Notes |
|---|---|---|
| GET | `/posts?search&status&sourceId&from&to` | `status` may be comma-separated |
| POST | `/posts` | multipart: `originalCaption`, `originalLanguage`, `sourceId?`, `postUrl?`, `articleUrl?`, `collectedAt?`, `notes?`, `images[]` |
| GET / PATCH / DELETE | `/posts/:id` | detail includes images, videos, translations, article, package, history |
| POST | `/posts/:id/images` | multipart `images[]` |
| PUT | `/posts/:id/images/order` | `{ imageIds: [] }` |
| DELETE | `/posts/:id/images/:imageId` | |
| GET | `/collector/integrations` | available collector integrations |
| POST | `/collector/preview` | `{ url }` → normalised URL, kind, duplicate, matched source, optional embed |

## Translation
| Method | Path | Notes |
|---|---|---|
| GET | `/translations/queue?filter&search` | filter: `all, caption_pending, caption_review, article_pending, article_review, failed, approved` |
| GET | `/translations?postId&kind` | history |
| POST | `/translations/caption/:postId` | `{ instructions?, sourceLanguage? }` — AI translation (503 if no provider) |
| POST | `/translations/caption/:postId/manual` | `{ text }` |
| POST | `/translations/article/:postId` | `{ mode: translate\|rewrite\|summarize, instructions? }` |
| PATCH | `/translations/:id` | `{ editedText?, editedTitle?, seoTitle?, metaDescription?, slug? }` |
| POST | `/translations/:id/approve` · `/reject` | |

## Video (Google Flow)
| Method | Path | Notes |
|---|---|---|
| GET/POST | `/prompt-templates` | PATCH/DELETE `/prompt-templates/:id` |
| GET | `/videos/config` | Flow URL, upload limit |
| GET | `/videos/queue?filter&search` | filter: `needs_video, in_progress, ready, all` |
| POST | `/videos/jobs` | `{ postId, imageId?, templateId?, prompt }` → status GENERATING |
| POST | `/videos/:id/upload` | multipart `video` + `durationSec?, width?, height?` → READY |
| POST | `/videos/upload` | multipart `video` + `postId` (no prior job) |
| PATCH | `/videos/:id` | `{ status: FAILED, error }`, `{ notes }`, `{ prompt }` |
| POST | `/videos/:id/select` | use in package |
| GET | `/videos/:id/download` | attachment |
| DELETE | `/videos/:id` | |

## Articles
| Method | Path | Notes |
|---|---|---|
| GET | `/articles?search&status` | |
| GET | `/articles/taxonomy` | known categories / tags |
| POST | `/articles/extract` | `{ url, includeContent }` — public pages only |
| POST | `/articles` | `{ postId, originalUrl? }` |
| GET / PATCH / DELETE | `/articles/:id` | |
| POST | `/articles/:id/approve` · `/reject` · `/reopen` | |

## Content packages
| Method | Path | Notes |
|---|---|---|
| GET | `/packages?status&search` | |
| GET | `/packages/candidates` | posts ready to package |
| GET | `/packages/readiness/:postId` | checklist |
| POST | `/packages/build/:postId` | create / refresh snapshot |
| GET / DELETE | `/packages/:id` | |
| POST | `/packages/:id/complete` · `/reopen` | |
| GET | `/packages/:id/export` | ZIP download |

## Other
| GET `/dashboard` | GET `/workflow/history?postId&entityType&success` | GET `/settings` | POST `/settings/ai/test` (admin) |
|---|---|---|---|

Media files are served at `/media/<storagePath>` (authenticated).
