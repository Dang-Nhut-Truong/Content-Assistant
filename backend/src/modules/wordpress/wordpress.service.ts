import { readFile } from 'node:fs/promises';
import type { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { openSecret, sealSecret } from '../../lib/secret-box.js';
import { absolutePath } from '../../lib/storage.js';
import { withPostSlot } from '../../lib/post-queue.js';
import { badRequest, conflict, HttpError, notFound } from '../../utils/http-error.js';
import { extractArticle } from '../articles/article-extractor.js';
import { DeeplError, deeplConfigured, deeplTranslate } from '../translation/deepl.service.js';
import { generateJson, type ProviderId } from '../ai/ai.service.js';
import { AiError, type JsonObjectSchema } from '../ai/ai.types.js';
import { ARTICLE_SCHEMA, ARTICLE_SYSTEM, articlePrompt, languageName } from '../translation/translation.prompts.js';
import { logHistory } from '../workflow/workflow.service.js';
import { htmlToText, textToHtml } from './content-format.js';
import { connect, forgetSession, normalizeSiteUrl, wpRequest, WpError, type WpCredentials } from './wp-client.js';
import type { publishSchema, siteSchema, updateSiteSchema } from './wordpress.schema.js';

type SiteRow = NonNullable<Awaited<ReturnType<typeof prisma.wordPressSite.findUnique>>>;

/** What the browser may see: never the password. */
const publicSite = ({ passwordEnc: _p, ...site }: SiteRow) => site;

function credentials(site: SiteRow): WpCredentials {
  const password = openSecret(site.passwordEnc);
  if (password === null) throw badRequest(`The saved password for ${site.name} can no longer be read (JWT_SECRET changed?). Enter the password again.`);
  return { url: site.url, username: site.username, password };
}

async function findSite(id: string) {
  const site = await prisma.wordPressSite.findUnique({ where: { id } });
  if (!site) throw notFound('WordPress site');
  return site;
}

export async function listSites() {
  const sites = await prisma.wordPressSite.findMany({ orderBy: { createdAt: 'asc' } });
  return sites.map(publicSite);
}

/** Logs in with the given details; only saves them when the login works. */
export async function createSite(input: z.infer<typeof siteSchema>) {
  const url = normalizeSiteUrl(input.url);
  if (await prisma.wordPressSite.findUnique({ where: { url } })) throw conflict('This site is already added. Edit it to change the login.');
  const creds = { url, username: input.username, password: input.password };
  const session = await connect(creds, true);
  const site = await prisma.wordPressSite.create({
    data: {
      name: input.name?.trim() || new URL(url).host.replace(/^www\./, ''),
      url,
      username: input.username,
      passwordEnc: sealSecret(input.password),
      authMode: session.auth.mode,
      wpUserName: session.user.name,
      lastCheckedAt: new Date(),
    },
  });
  return publicSite(site);
}

export async function updateSite(id: string, input: z.infer<typeof updateSiteSchema>) {
  const site = await findSite(id);
  const old = credentials(site);
  const url = input.url ? normalizeSiteUrl(input.url) : site.url;
  if (url !== site.url && (await prisma.wordPressSite.findUnique({ where: { url } }))) throw conflict('Another saved site already uses this address');
  const creds = { url, username: input.username ?? site.username, password: input.password || old.password };
  forgetSession(old);
  const session = await connect(creds, true);
  const updated = await prisma.wordPressSite.update({
    where: { id },
    data: {
      name: input.name?.trim() || site.name,
      url,
      username: creds.username,
      passwordEnc: input.password ? sealSecret(input.password) : site.passwordEnc,
      authMode: session.auth.mode,
      wpUserName: session.user.name,
      lastCheckedAt: new Date(),
      lastError: null,
    },
  });
  return publicSite(updated);
}

export async function deleteSite(id: string) {
  const site = await findSite(id);
  const password = openSecret(site.passwordEnc);
  if (password !== null) forgetSession({ url: site.url, username: site.username, password });
  await prisma.wordPressSite.delete({ where: { id } });
}

/** Logs in again and records the outcome on the site. */
export async function testSite(id: string) {
  const site = await findSite(id);
  try {
    const session = await connect(credentials(site), true);
    const updated = await prisma.wordPressSite.update({
      where: { id },
      data: { authMode: session.auth.mode, wpUserName: session.user.name, lastCheckedAt: new Date(), lastError: null },
    });
    return publicSite(updated);
  } catch (err) {
    await prisma.wordPressSite.update({ where: { id }, data: { lastCheckedAt: new Date(), lastError: (err as Error).message } });
    throw err;
  }
}

export async function listCategories(id: string) {
  const site = await findSite(id);
  const { data } = await wpRequest<{ id: number; name: string; parent: number }[]>(credentials(site), 'GET', '/wp/v2/categories', {
    params: { per_page: 100, orderby: 'name', hide_empty: 0, _fields: 'id,name,parent' },
  });
  return data.map((c) => ({ id: c.id, name: htmlDecode(c.name), parent: c.parent }));
}

const htmlDecode = (s: string) => s.replace(/&amp;/g, '&').replace(/&#0?39;|&#8217;/g, '’').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** System prompt for an article in any target language (Finnish keeps its detailed editor prompt). */
function articleSystem(target: string) {
  if (target.toLowerCase().startsWith('fi')) return ARTICLE_SYSTEM;
  const lang = languageName(target);
  return `You are an experienced ${lang} web editor who prepares articles for a ${lang} WordPress site.
Write natural, idiomatic ${lang} that a native reader would find fluent:
- keep names of people, places and organisations, numbers, dates and facts exactly as in the source
- never invent facts, quotes, names or details that are not in the source
- do not silently drop important information; keep every paragraph
- quotes must stay quotes; do not add a source attribution line
In the JSON fields named "finnish…", write ${lang} (the field names are fixed).

Return only the JSON object requested.`;
}

/**
 * Translates an article (title + plain-text content) with the chosen engine: an AI provider
 * (one JSON request) or DeepL (title and text separately). Throws HttpError AI_QUOTA / AI_ERROR.
 */
export async function translateArticleText(input: {
  title: string;
  content: string;
  sourceUrl?: string | null;
  sourceLanguage?: string;
  targetLanguage?: string;
  engine?: string;
}) {
  const target = input.targetLanguage ?? 'fi';
  const engine = input.engine ?? 'ai';
  try {
    if (engine === 'deepl') {
      if (!deeplConfigured()) throw new AiError('DeepL is not configured (DEEPL_API_KEY)', 'not_configured');
      const source = input.sourceLanguage && input.sourceLanguage !== 'auto' ? input.sourceLanguage : undefined;
      try {
        const started = Date.now();
        const [t, c] = await Promise.all([
          input.title ? deeplTranslate(input.title, { targetLanguage: target, sourceLanguage: source }) : Promise.resolve({ text: '', model: '' }),
          deeplTranslate(input.content, { targetLanguage: target, sourceLanguage: source }),
        ]);
        return { title: t.text, content: c.text, provider: 'deepl', model: c.model, durationMs: Date.now() - started };
      } catch (err) {
        const status = err instanceof DeeplError ? err.status : undefined;
        throw new AiError((err as Error).message, status === 456 || status === 429 ? 'quota' : 'provider_error');
      }
    }
    if (input.content.length > CHUNK_CHARS) return await translateInParts(input, target, engine);
    const result = await hedged(() => generateJson(
      {
        system: articleSystem(target),
        prompt: articlePrompt({ title: input.title, content: input.content, url: input.sourceUrl ?? null, sourceLanguage: input.sourceLanguage ?? 'auto', mode: 'translate' })
          .replaceAll('Finnish', target.toLowerCase().startsWith('fi') ? 'Finnish' : languageName(target)),
        schema: ARTICLE_SCHEMA,
        schemaName: 'translated_article',
        maxTokens: 32000,
      },
      engine === 'ai' ? undefined : (engine as ProviderId),
    ));
    return { title: result.data.finnishTitle, content: htmlToText(result.data.finnishContent), provider: result.provider, model: result.model, durationMs: result.durationMs };
  } catch (err) {
    if (err instanceof AiError) {
      const status = err.kind === 'quota' ? 429 : err.kind === 'not_configured' ? 503 : err.kind === 'timeout' ? 504 : err.kind === 'truncated' ? 422 : 502;
      throw new WpError(err.message, status, err.kind === 'quota' ? 'AI_QUOTA' : err.kind === 'truncated' ? 'AI_TRUNCATED' : 'AI_ERROR');
    }
    throw err;
  }
}

// ─── Long articles: translated in parts ───────────────────────

/**
 * Above this many characters an article is split at paragraph boundaries and the parts are
 * translated at the same time: every request stays short (fast, no time-out), and the whole
 * article is done in roughly the time of one part.
 */
const CHUNK_CHARS = 3500;
const PARTS_AT_ONCE = 6;
/** A part still running after this long gets a second, identical request; the first answer wins. */
const HEDGE_AFTER_MS = 45_000;

/**
 * Runs fn; if it has not finished after `afterMs`, starts it once more and returns whichever succeeds first.
 * Pooled/reseller endpoints vary a lot (the same request takes 20 s or 200 s), so a second try usually wins.
 */
function hedged<T>(fn: () => Promise<T>, afterMs = HEDGE_AFTER_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let running = 0;
    let lastError: unknown;
    const start = () => {
      running++;
      fn().then(
        (v) => { if (!settled) { settled = true; clearTimeout(timer); resolve(v); } },
        (err) => {
          running--;
          lastError = err;
          if (settled) return;
          // A failure before the hedge fires: start the second attempt now instead of waiting
          if (!hedgeStarted) { hedgeStarted = true; clearTimeout(timer); start(); return; }
          if (running === 0) { settled = true; reject(lastError); }
        },
      );
    };
    let hedgeStarted = false;
    const timer = setTimeout(() => { if (!settled && !hedgeStarted) { hedgeStarted = true; start(); } }, afterMs);
    start();
  });
}

const PART_SCHEMA: JsonObjectSchema = {
  type: 'object',
  properties: { translation: { type: 'string', description: 'The translated part, in the same plain-text format' } },
  required: ['translation'],
  additionalProperties: false,
};
const TITLE_SCHEMA: JsonObjectSchema = {
  type: 'object',
  properties: { title: { type: 'string', description: 'The translated headline' } },
  required: ['title'],
  additionalProperties: false,
};

/** Paragraph-aligned parts of at most ~CHUNK_CHARS characters (a single huge paragraph is cut at sentences). */
export function splitIntoParts(text: string, max = CHUNK_CHARS): string[] {
  const paragraphs = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const pieces = paragraphs.flatMap((p) => {
    if (p.length <= max) return [p];
    const sentences = p.match(/[^.!?…]+[.!?…]+["'”»)]*\s*|[^.!?…]+$/g) ?? [p];
    const out: string[] = [];
    let cur = '';
    for (const sentence of sentences) {
      if (cur && cur.length + sentence.length > max) { out.push(cur.trim()); cur = ''; }
      cur += sentence;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  });
  const parts: string[] = [];
  let cur: string[] = [];
  let len = 0;
  for (const piece of pieces) {
    if (cur.length && len + piece.length > max) { parts.push(cur.join('\n\n')); cur = []; len = 0; }
    cur.push(piece);
    len += piece.length + 2;
  }
  if (cur.length) parts.push(cur.join('\n\n'));
  return parts;
}

async function translateInParts(input: { title: string; content: string; sourceLanguage?: string }, target: string, engine: string) {
  const provider = engine === 'ai' ? undefined : (engine as ProviderId);
  const lang = languageName(target);
  const from = languageName(input.sourceLanguage ?? 'auto');
  const system = `${articleSystem(target)}

You receive one part of a longer article at a time. Translate the whole part faithfully into ${lang}: keep every
paragraph, the blank lines between paragraphs and the "## " (subheading), "• " (list item) and "> " (quote) markers.
Do not summarise, do not add anything, do not add a title.`;
  const parts = splitIntoParts(input.content);
  const started = Date.now();
  let model = '';
  let providerName = '';

  // One request per part, a few at a time; a part that times out is tried once more
  const translatePart = async (part: string, i: number) => {
    const ask = () =>
      generateJson(
        {
          system,
          prompt: `Part ${i + 1} of ${parts.length} of an article, from ${from} into ${lang}.\n\n<part>\n${part}\n</part>`,
          schema: PART_SCHEMA,
          schemaName: 'article_part',
          maxTokens: 16000,
        },
        provider,
      );
    // Slow or failed part: a second request (see hedged); a part that fails twice is tried a last time
    let r;
    try {
      r = await hedged(ask);
    } catch (err) {
      if (!(err instanceof AiError && (err.kind === 'timeout' || err.kind === 'provider_error' || err.kind === 'invalid_output'))) throw err;
      r = await ask();
    }
    model = r.model;
    providerName = r.provider;
    return r.data.translation.trim();
  };

  const results: string[] = new Array(parts.length);
  let next = 0;
  const worker = async () => {
    while (next < parts.length) {
      const i = next++;
      results[i] = await translatePart(parts[i], i);
    }
  };
  const titleTask = input.title.trim()
    ? hedged(() => generateJson(
        {
          system: articleSystem(target),
          prompt: `Translate this news headline from ${from} into ${lang}. Keep it a headline.\n\n<title>\n${input.title}\n</title>`,
          schema: TITLE_SCHEMA,
          schemaName: 'headline',
          maxTokens: 2000,
        },
        provider,
      )).then((r) => r.data.title.trim())
    : Promise.resolve('');
  const [title] = await Promise.all([titleTask, ...Array.from({ length: Math.min(PARTS_AT_ONCE, parts.length) }, worker)]);
  return { title, content: results.join('\n\n'), provider: providerName, model, durationMs: Date.now() - started, parts: parts.length };
}

const RATE_LIMIT_WAIT_MS = 60_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Collected post → WordPress, without any click: read the article behind the post's news link,
 * translate its title and text, publish it on the site with the first image as featured image,
 * and store the new link on the post (wpStatus / wpLink / wpError).
 */
export async function autoPublishPost(
  postId: string,
  siteId: string,
  opts: { targetLanguage?: string; engine?: string; sourceLanguage?: string; userId?: string | null } = {},
) {
  const post = await prisma.contentPost.findUnique({ where: { id: postId }, include: { images: { orderBy: { position: 'asc' }, take: 1 } } });
  if (!post?.articleUrl) return null;
  const done = await prisma.wordPressPublication.findFirst({ where: { postId, siteId, status: 'publish' } });
  if (done) {
    await prisma.contentPost.update({ where: { id: postId }, data: { wpStatus: 'PUBLISHED', wpLink: done.link, wpError: null } });
    return done;
  }
  await prisma.contentPost.update({ where: { id: postId }, data: { wpStatus: 'PENDING', wpError: null } });
  try {
    const article = await extractArticle(post.articleUrl, true);
    if (!article.content || article.wordCount < 30) throw badRequest(`No article text was found on ${new URL(article.url).hostname}`);

    const ask = () =>
      translateArticleText({
        title: article.title ?? '',
        content: article.content!,
        sourceUrl: article.url,
        sourceLanguage: opts.sourceLanguage,
        targetLanguage: opts.targetLanguage,
        engine: opts.engine,
      });
    let translated;
    try {
      translated = await ask();
    } catch (err) {
      // A per-minute limit (wait for it to clear) or a slow/stuck AI service (short pause): try once more
      if (!(err instanceof HttpError && ['AI_QUOTA', 'AI_ERROR'].includes(err.code ?? ''))) throw err;
      await sleep(err.code === 'AI_QUOTA' ? RATE_LIMIT_WAIT_MS : 30_000);
      translated = await ask();
    }
    if (!translated.title.trim() || !translated.content.trim()) throw badRequest('The translation came back empty');

    const pub = await publish(
      {
        siteId,
        postId,
        sourceUrl: article.url,
        title: translated.title.trim(),
        content: translated.content,
        status: 'publish',
        categories: [],
        featuredImageId: post.images[0]?.id ?? null,
      },
      opts.userId ?? undefined,
    );
    await prisma.contentPost.update({ where: { id: postId }, data: { wpStatus: 'PUBLISHED', wpLink: pub.link, wpError: null } });
    return pub;
  } catch (err) {
    const message = (err as Error).message.slice(0, 1000);
    console.warn(`[wordpress] auto-publish failed for ${postId}:`, message);
    await prisma.contentPost.update({ where: { id: postId }, data: { wpStatus: 'FAILED', wpError: message } }).catch(() => undefined);
    await logHistory({ postId, entityType: 'wordpress', action: 'wordpress_failed', message: `WordPress publishing failed: ${message}`, success: false, userId: opts.userId ?? undefined }).catch(() => undefined);
    throw err;
  }
}

/** "Retry" on a post: runs the automatic publishing again in the background. */
export async function retryPublish(postId: string, input: { siteId?: string; engine?: string; targetLanguage?: string }, userId?: string) {
  const post = await prisma.contentPost.findUnique({ where: { id: postId } });
  if (!post) throw notFound('Post');
  if (!post.articleUrl) throw badRequest('This post has no news article link');
  if (post.wpStatus === 'PENDING' || post.wpStatus === 'QUEUED') throw conflict('Publishing is already in progress or waiting in line');
  const job = await prisma.collectJob.findFirst({ where: { postIds: { has: postId } }, orderBy: { createdAt: 'desc' } });
  const siteId = input.siteId ?? job?.wpSiteId ?? (await prisma.wordPressSite.findFirst({ orderBy: { createdAt: 'asc' } }))?.id;
  if (!siteId) throw badRequest('Set up a WordPress site first (WordPress tab)');
  await findSite(siteId);
  // Same line as the collection runs: at most TRANSLATE_CONCURRENCY posts at a time
  await prisma.contentPost.update({ where: { id: postId }, data: { wpStatus: 'QUEUED', wpError: null } });
  void withPostSlot(() => autoPublishPost(postId, siteId, {
    engine: input.engine ?? job?.translator ?? 'ai',
    targetLanguage: input.targetLanguage ?? job?.targetLanguage ?? 'fi',
    sourceLanguage: job?.language ?? post.originalLanguage,
    userId,
  })).catch(() => undefined);
  return { status: 'QUEUED' };
}

/** Uploads one collected image to the media library and returns its id. */
async function uploadImage(creds: WpCredentials, imageId: string, postId: string | undefined, title: string) {
  const img = await prisma.contentImage.findUnique({ where: { id: imageId } });
  if (!img || (postId && img.postId !== postId)) throw badRequest('The featured image must be one of the post images');
  const bytes = await readFile(absolutePath(img.storagePath));
  const ext = img.storagePath.split('.').pop() ?? 'jpg';
  const base = title.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'image';
  const { data } = await wpRequest<{ id: number }>(creds, 'POST', '/wp/v2/media', {
    data: bytes,
    timeout: 120_000,
    headers: { 'Content-Type': img.mimeType, 'Content-Disposition': `attachment; filename="${base}.${ext}"` },
  });
  return data.id;
}

/** Creates the post on WordPress and returns its public link. */
export async function publish(input: z.infer<typeof publishSchema>, userId?: string) {
  const site = await findSite(input.siteId);
  const creds = credentials(site);
  if (input.postId && !(await prisma.contentPost.findUnique({ where: { id: input.postId }, select: { id: true } }))) throw notFound('Post');

  const featured = input.featuredImageId ? await uploadImage(creds, input.featuredImageId, input.postId, input.title) : undefined;
  const { data } = await wpRequest<{ id: number; link: string; status: string }>(creds, 'POST', '/wp/v2/posts', {
    data: {
      title: input.title,
      content: textToHtml(input.content),
      status: input.status,
      ...(input.categories.length ? { categories: input.categories } : {}),
      ...(featured ? { featured_media: featured } : {}),
    },
  });

  const publication = await prisma.wordPressPublication.create({
    data: {
      siteId: site.id,
      postId: input.postId ?? null,
      sourceUrl: input.sourceUrl ?? null,
      wpPostId: data.id,
      title: input.title,
      link: data.link,
      status: data.status,
      createdById: userId ?? null,
    },
  });
  if (input.postId) {
    await logHistory({
      postId: input.postId,
      entityType: 'wordpress',
      entityId: publication.id,
      action: data.status === 'publish' ? 'wordpress_published' : 'wordpress_draft',
      message: `${data.status === 'publish' ? 'Published' : 'Saved as draft'} on ${site.name}: ${data.link}`,
      metadata: { link: data.link, wpPostId: data.id },
      userId,
    });
  }
  return { ...publication, editUrl: `${site.url}/wp-admin/post.php?post=${data.id}&action=edit`, siteName: site.name };
}

export async function listPublications(q: { postId?: string; skip: number; take: number }) {
  const where = q.postId ? { postId: q.postId } : {};
  const [items, total] = await Promise.all([
    prisma.wordPressPublication.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: q.skip,
      take: q.take,
      include: { site: { select: { name: true, url: true } } },
    }),
    prisma.wordPressPublication.count({ where }),
  ]);
  return {
    items: items.map(({ site, ...p }) => ({ ...p, siteName: site.name, editUrl: `${site.url}/wp-admin/post.php?post=${p.wpPostId}&action=edit` })),
    total,
  };
}
