import { readFile } from 'node:fs/promises';
import type { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { notify, refresh } from '../../lib/realtime.js';
import { openSecret, sealSecret } from '../../lib/secret-box.js';
import { absolutePath } from '../../lib/storage.js';
import { STOPPED_MESSAGE, StoppedError, stillWanted, throwIfStopped, ticket, withPostSlot, type PostTicket } from '../../lib/post-queue.js';
import { badRequest, conflict, notFound } from '../../utils/http-error.js';
import { extractArticle } from '../articles/article-extractor.js';
import { logHistory } from '../workflow/workflow.service.js';
import { textToHtml } from './content-format.js';
import { connect, forgetSession, normalizeSiteUrl, wpRequest, type WpCredentials } from './wp-client.js';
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
  if (await prisma.wordPressSite.findFirst({ where: { url } })) throw conflict('This site is already added. Edit it to change the login.');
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
  if (url !== site.url && (await prisma.wordPressSite.findFirst({ where: { url } }))) throw conflict('Another saved site already uses this address');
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


/**
 * Publishes the article of a collected post on WordPress, translated by Chrome's built-in
 * translator (in the extension or the post page): with the first image as featured image, and
 * stores the new link on the post (wpStatus / wpLink / wpError).
 */
export async function autoPublishPost(
  postId: string,
  siteId: string,
  opts: {
    userId?: string | null;
    ticket?: PostTicket;
    /** The article translated by Chrome's translator. */
    translated: { title: string; content: string; sourceUrl: string };
    /** Publish again even when this site already has the article (republish from the saved text). */
    force?: boolean;
  },
) {
  const t = opts.ticket;
  throwIfStopped(t);
  const post = await prisma.contentPost.findUnique({ where: { id: postId }, include: { images: { orderBy: { position: 'asc' }, take: 1 } } });
  if (!post?.articleUrl) return null;
  const done = opts.force ? null : await prisma.wordPressPublication.findFirst({ where: { postId, siteId, status: 'publish' } });
  if (done) {
    await prisma.contentPost.update({ where: { id: postId }, data: { wpStatus: 'PUBLISHED', wpLink: done.link, wpError: null } });
    return done;
  }
  await prisma.contentPost.update({ where: { id: postId }, data: { wpStatus: 'PENDING', wpError: null } });
  try {
    const { translated } = opts;
    const { sourceUrl } = translated;
    // Stopped while translating: nothing is published
    throwIfStopped(t);
    if (!translated.title.trim() || !translated.content.trim()) throw badRequest('The translation came back empty');
    // Keep the translation: Republish uses it later without reading or translating the article again
    await prisma.contentPost.update({ where: { id: postId }, data: { wpTitle: translated.title.trim(), wpContent: translated.content } });

    const pub = await publish(
      {
        siteId,
        postId,
        sourceUrl,
        title: translated.title.trim(),
        content: translated.content,
        status: 'publish',
        categories: [],
        featuredImageId: post.images[0]?.id ?? null,
      },
      opts.userId ?? undefined,
    );
    await prisma.contentPost.update({ where: { id: postId }, data: { wpStatus: 'PUBLISHED', wpLink: pub.link, wpError: null } });
    refresh('posts', 'collect-jobs', 'wordpress');
    notify({ level: 'success', title: 'Published on WordPress', message: translated.title.trim().slice(0, 140), link: `/posts/${postId}`, silent: true });
    return pub;
  } catch (err) {
    // Stopped by the user: the Stop action already recorded it on the post
    if (err instanceof StoppedError || !stillWanted(t)) {
      await prisma.contentPost
        .updateMany({ where: { id: postId, wpStatus: { in: ['PENDING', 'QUEUED'] } }, data: { wpStatus: 'FAILED', wpError: STOPPED_MESSAGE } })
        .catch(() => undefined);
      throw new StoppedError();
    }
    const message = (err as Error).message.slice(0, 1000);
    console.warn(`[wordpress] auto-publish failed for ${postId}:`, message);
    await prisma.contentPost.update({ where: { id: postId }, data: { wpStatus: 'FAILED', wpError: message } }).catch(() => undefined);
    refresh('posts', 'collect-jobs', 'wordpress');
    notify({ level: 'warning', title: 'WordPress publishing failed', message: message.slice(0, 240), link: `/posts/${postId}` });
    await logHistory({ postId, entityType: 'wordpress', action: 'wordpress_failed', message: `WordPress publishing failed: ${message}`, success: false, userId: opts.userId ?? undefined }).catch(() => undefined);
    throw err;
  }
}

/**
 * The news article behind a post, as plain text, for the browser's translator (it translates in
 * the page or the extension, then sends the result to retryPublish / the collection run).
 */
export async function prepareArticle(postId: string) {
  const post = await prisma.contentPost.findUnique({ where: { id: postId }, select: { articleUrl: true } });
  if (!post) throw notFound('Post');
  if (!post.articleUrl) throw badRequest('This post has no news article link');
  const article = await extractArticle(post.articleUrl, true);
  if (!article.content || article.wordCount < 30) throw badRequest(`No article text was found on ${new URL(article.url).hostname}`);
  // A runaway title (a whole paragraph) would be refused later: keep its first 300 characters
  return { title: (article.title ?? '').trim().slice(0, 300), content: article.content, sourceUrl: article.url };
}

/** "Retry" on a post: publishes the article the post page translated with Chrome (in the background). */
export async function retryPublish(
  postId: string,
  input: { siteId?: string; translated: { title: string; content: string; sourceUrl: string } },
  userId?: string,
) {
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
  const t = ticket(postId);
  void withPostSlot(() => autoPublishPost(postId, siteId, { userId, ticket: t, translated: input.translated }), t).catch(() => undefined);
  return { status: 'QUEUED' };
}

/** Publishes the saved translation again (a new WordPress post): no reading, no translating. */
export async function republishSaved(postId: string, input: { siteId?: string }, userId?: string) {
  const post = await prisma.contentPost.findUnique({ where: { id: postId }, select: { articleUrl: true, wpStatus: true, wpTitle: true, wpContent: true } });
  if (!post) throw notFound('Post');
  if (!post.wpTitle || !post.wpContent) throw badRequest('No saved translation for this post: use Retry to translate it again');
  if (!post.articleUrl) throw badRequest('This post has no news article link');
  if (post.wpStatus === 'PENDING' || post.wpStatus === 'QUEUED') throw conflict('Publishing is already in progress or waiting in line');
  const job = await prisma.collectJob.findFirst({ where: { postIds: { has: postId } }, orderBy: { createdAt: 'desc' } });
  const siteId = input.siteId ?? job?.wpSiteId ?? (await prisma.wordPressSite.findFirst({ orderBy: { createdAt: 'asc' } }))?.id;
  if (!siteId) throw badRequest('Set up a WordPress site first (WordPress tab)');
  await findSite(siteId);
  await prisma.contentPost.update({ where: { id: postId }, data: { wpStatus: 'QUEUED', wpError: null } });
  const t = ticket(postId);
  const translated = { title: post.wpTitle, content: post.wpContent, sourceUrl: post.articleUrl };
  void withPostSlot(() => autoPublishPost(postId, siteId, { userId, ticket: t, translated, force: true }), t).catch(() => undefined);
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

/**
 * The post's published WordPress article: its link and the public URL of its featured image
 * (services such as Make.com fetch the photo from there). Null when it was never published.
 */
export async function publishedArticle(postId: string): Promise<{ link: string; imageUrl: string | null } | null> {
  const pub = await prisma.wordPressPublication.findFirst({ where: { postId, status: 'publish' }, orderBy: { createdAt: 'desc' }, include: { site: true } });
  if (!pub) return null;
  let imageUrl: string | null = null;
  try {
    const creds = credentials(pub.site);
    const { data: wpPost } = await wpRequest<{ featured_media?: number }>(creds, 'GET', `/wp/v2/posts/${pub.wpPostId}`, { params: { _fields: 'featured_media' } });
    if (wpPost.featured_media) {
      const { data: media } = await wpRequest<{ source_url?: string }>(creds, 'GET', `/wp/v2/media/${wpPost.featured_media}`, { params: { _fields: 'source_url' } });
      imageUrl = media.source_url ?? null;
    }
  } catch (err) {
    console.warn(`[wordpress] featured image lookup failed for ${postId}:`, (err as Error).message);
  }
  return { link: pub.link, imageUrl };
}
