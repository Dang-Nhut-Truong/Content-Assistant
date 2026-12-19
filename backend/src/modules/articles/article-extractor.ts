import * as cheerio from 'cheerio';
import { fetchPublicHtml } from '../../utils/safe-fetch.js';

export interface ExtractedArticle {
  url: string;
  title: string | null;
  description: string | null;
  siteName: string | null;
  imageUrl: string | null;
  author: string | null;
  publishedAt: string | null;
  /** Main text, only when the user confirmed they have permission to use the content. */
  content: string | null;
  wordCount: number;
}

/**
 * Reads public metadata (title, description, site) from an article page.
 * The full text is only extracted when the editor confirms usage permission;
 * pages behind logins or paywalls are not bypassed.
 */
export async function extractArticle(url: string, includeContent: boolean): Promise<ExtractedArticle> {
  const { html, finalUrl } = await fetchPublicHtml(url);
  const $ = cheerio.load(html);
  const meta = (sel: string) => $(sel).attr('content')?.trim() || null;

  const title = pickTitle($, meta('meta[property="og:site_name"]'));

  let content: string | null = null;
  if (includeContent) {
    $('script, style, noscript, iframe, nav, header, footer, aside, form, figure figcaption, .ad, .ads, .advert, .share, .social, .related, .comments, [aria-hidden="true"], .sharedaddy, .sd-sharing, .sd-like, .jp-relatedposts, #jp-post-flair, .addtoany_share_save_container, .heateor_sss_sharing_container, .post-tags, .tags-links, .post-navigation, .navigation, .author-box, [class*="author-box"], [class*="autor-box"], [class*="author-bio"], .post-share, .post-divider, .wp-block-buttons').remove();
    const candidates = ['[itemprop="articleBody"]', '.entry-content', '.post-content', '.article-content', '.article-body', 'article', 'main', 'body'];
    for (const sel of candidates) {
      const root = $(sel).first();
      if (!root.length) continue;
      const blocks = root
        .find('h2, h3, p, li, blockquote')
        .map((_, el) => {
          const text = $(el).text().replace(/\s+/g, ' ').trim();
          if (!text || /^(views|visualiza[cç](ões|oes)|lượt xem|katselukerrat)\s*:?\s*[\d.,]+$/i.test(text)) return null;
          const tag = el.tagName.toLowerCase();
          if (tag === 'h2' || tag === 'h3') return `## ${text}`;
          if (tag === 'li') return `• ${text}`;
          if (tag === 'blockquote') return `> ${text}`;
          return text;
        })
        .get()
        .filter((t): t is string => Boolean(t) && t.length > 1);
      const joined = blocks.join('\n\n');
      if (joined.split(/\s+/).length > 80 || sel === 'body') {
        content = joined || null;
        break;
      }
    }
  }

  return {
    url: finalUrl,
    title,
    description: meta('meta[property="og:description"]') ?? meta('meta[name="description"]'),
    siteName: meta('meta[property="og:site_name"]') ?? new URL(finalUrl).hostname.replace(/^www\./, ''),
    imageUrl: meta('meta[property="og:image"]'),
    author: meta('meta[name="author"]') ?? meta('meta[property="article:author"]'),
    publishedAt: meta('meta[property="article:published_time"]'),
    content,
    wordCount: content ? content.split(/\s+/).length : 0,
  };
}

const clean = (s: string | undefined | null) => (s ?? '').replace(/\s+/g, ' ').trim();

/**
 * The article headline. Many sites put a generic og:title (the site name) first, so the page's
 * own headline (h1) wins; then og:title / twitter:title / <title>, without the " | Site name" suffix.
 */
function pickTitle($: cheerio.CheerioAPI, siteName: string | null): string | null {
  const docTitle = clean($('title').first().text());
  const site = clean(siteName).toLowerCase();
  const isGeneric = (t: string) => {
    const l = t.toLowerCase();
    return t.length < 8 || (site.length > 0 && (l === site || l.startsWith(`${site} –`) || l.startsWith(`${site} -`) || l.startsWith(`${site} |`)));
  };
  const headings = $('article h1, .entry-title, .post-title, h1')
    .map((_, el) => clean($(el).text()))
    .get()
    .filter((t) => t && !isGeneric(t));
  // Prefer a heading that also appears in the document title (that is the headline, not a logo)
  const inTitle = headings.find((h) => docTitle.includes(h.slice(0, 40)));
  if (inTitle ?? headings[0]) return inTitle ?? headings[0];

  const metas = $('meta[property="og:title"], meta[name="twitter:title"]')
    .map((_, el) => clean($(el).attr('content')))
    .get()
    .filter((t) => t && !isGeneric(t));
  const stripSite = (t: string) => t.replace(/\s+[|–—-]\s+[^|–—-]{2,60}$/, '').trim() || t;
  if (metas[0]) return stripSite(metas[0]);
  return docTitle ? stripSite(docTitle) : null;
}
