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
| POST | `/posts/delete` | `{ ids: [] }` — delete several posts with their media (running work is stopped first) → `{ deleted }` |
| POST | `/posts/stop` | `{ ids: [] }` or `{ ids: "all" }` — stop caption translation / WordPress publishing that is waiting or running; a stopped article is never published (`wpStatus` FAILED, `wpError` "Stopped by you…") → `{ stopped }` |
| POST | `/posts/:id/images` | multipart `images[]` |
| PUT | `/posts/:id/images/order` | `{ imageIds: [] }` |
| DELETE | `/posts/:id/images/:imageId` | |
| POST | `/sources/:id/reset-walk` | forget where the photo walk of this Page got to (next run starts from the first photo) |
| GET | `/collector/integrations` | available collector integrations |
| POST | `/collector/preview` | `{ url }` → normalised URL, kind, duplicate, matched source, optional embed |
| GET | `/collector/jobs` | last 10 automatic collection runs |
| POST | `/collector/jobs` | `{ pageUrl, count (1-50), autoTranslate?, language?, targetLanguage?, translator?, requireArticle?, wpSiteId? }` (wpSiteId: publish each article on that WordPress site) → `{ job, token }`; finds or creates the source |
| GET | `/collector/jobs/:id` | run status, `collected/requested`, `postIds` |
| POST | `/collector/jobs/:id/cancel` | stop a run |
| DELETE | `/collector/jobs/:id` | remove a finished run (posts are kept) |

### Extension endpoints
Authenticated by the run's one-off token in `X-Collect-Token` (no session cookie). A stopped or finished run answers `409`.

| Method | Path | Notes |
|---|---|---|
| POST | `/ext/jobs/:id/start` | `{ pageName? }` → `{ count }`, marks the run RUNNING |
| POST | `/ext/jobs/:id/filter` | `{ urls: [] }` → `{ fresh, known }`, drops posts collected before |
| POST | `/ext/jobs/:id/posts` | multipart: `postUrl`, `caption`, `articleUrl?`, `images[]` → `created` or `skipped`; queues the Finnish caption translation |
| POST | `/ext/jobs/:id/skip` | `{ postUrl, reason: no_article\|empty }` - a post the extension left out (counted as skipped) |
| POST | `/ext/jobs/:id/finish` | `{ error? }` |

## Translation
| Method | Path | Notes |
|---|---|---|
| GET | `/translations/queue?filter&search` | filter: `all, caption_pending, caption_review, article_pending, article_review, failed, approved` |
| GET | `/translations?postId&kind` | history |
| POST | `/translations/caption/:postId` | `{ text, sourceLanguage?, targetLanguage? }` — saves a caption translated by Chrome's translator in the page as a new version |
| POST | `/translations/caption/:postId/manual` | `{ text }` |
| POST | `/translations/article/:postId` | `{ mode: translate\|rewrite\|summarize, instructions? }` |
| PATCH | `/translations/:id` | `{ editedText?, editedTitle?, seoTitle?, metaDescription?, slug? }` |
| POST | `/translations/:id/approve` · `/reject` | |

Translation errors carry a code: `AI_NOT_CONFIGURED` (503), `AI_QUOTA` (429: the chosen engine is out of tokens, credit or daily quota; pick another engine), `AI_TRUNCATED` (422: the model hit its output limit, so the result would be incomplete and nothing is saved as finished), `AI_TIMEOUT` (504), otherwise `AI_PROVIDER_ERROR` (502). A finished translation that is much shorter than the original or is missing paragraphs is saved with a `warning`. During automatic collection, when the engine runs out of quota the remaining captions of that run are left untranslated and the run gets a `translationIssue`.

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

## WordPress publishing
The password is stored encrypted (AES-256-GCM, key derived from `JWT_SECRET`) and never returned. Login: Application Password (Basic auth) first, then the normal `wp-login.php` login with a REST nonce.

| Method | Path | Notes |
|---|---|---|
| GET | `/wordpress/sites` | saved sites (no password) |
| POST | `/wordpress/sites` | `{ url, username, password, name? }` — logs in first, saves only if it works (https only, http for localhost) |
| PATCH / DELETE | `/wordpress/sites/:id` | empty `password` keeps the saved one |
| POST | `/wordpress/sites/:id/test` | log in again |
| GET | `/wordpress/sites/:id/categories` | |
| GET | `/wordpress/posts/:id/article` | the post's news article as plain text `{ title, content, sourceUrl }`, for translating it in the browser |
| POST | `/wordpress/posts/:id/publish` | `{ siteId?, engine?, targetLanguage?, translated? }` (with `engine: "browser"`, `translated: { title, content, sourceUrl }` is the page's own translation and is published as is) — read the post's article, translate, publish (background; see `wpStatus` / `wpLink` / `wpError` on the post) |
| GET | `/wordpress/publications?postId` | published posts |

Content is plain text: blank line = paragraph, `## ` subheading, `• ` list item, `> ` quote (converted to HTML on publish).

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
| GET `/dashboard` | GET `/workflow/history?postId&entityType&success` | GET `/settings` |
|---|---|---|---|

Media files are served at `/media/<storagePath>` (authenticated).
