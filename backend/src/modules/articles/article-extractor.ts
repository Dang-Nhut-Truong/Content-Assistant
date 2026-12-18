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

  const title = meta('meta[property="og:title"]') ?? meta('meta[name="twitter:title"]') ?? ($('h1').first().text().trim() || $('title').text().trim() || null);

  let content: string | null = null;
  if (includeContent) {
    $('script, style, noscript, iframe, nav, header, footer, aside, form, figure figcaption, .ad, .ads, .advert, .share, .social, .related, .comments, [aria-hidden="true"]').remove();
    const candidates = ['article', '[itemprop="articleBody"]', '.entry-content', '.post-content', '.article-content', '.article-body', 'main', 'body'];
    for (const sel of candidates) {
      const root = $(sel).first();
      if (!root.length) continue;
      const blocks = root
        .find('h2, h3, p, li, blockquote')
        .map((_, el) => {
          const text = $(el).text().replace(/\s+/g, ' ').trim();
          if (!text) return null;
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
