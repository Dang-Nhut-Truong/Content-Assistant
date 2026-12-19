import * as cheerio from 'cheerio';

/**
 * The editor works on plain text: paragraphs separated by a blank line, "## " for a subheading,
 * "• " (or "- ") for a list item and "> " for a quote, the same format the article extractor produces.
 */

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Plain text → WordPress post HTML. */
export function textToHtml(text: string): string {
  const blocks = text.replace(/\r\n?/g, '\n').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const out: string[] = [];
  let list: string[] = [];
  const flush = () => {
    if (list.length) out.push(`<ul>\n${list.map((li) => `<li>${li}</li>`).join('\n')}\n</ul>`);
    list = [];
  };
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim());
    if (lines.every((l) => /^[•\-*]\s+/.test(l))) {
      list.push(...lines.map((l) => escape(l.replace(/^[•\-*]\s+/, ''))));
      continue;
    }
    flush();
    if (/^#{2,3}\s+/.test(block)) {
      const level = block.startsWith('###') ? 3 : 2;
      out.push(`<h${level}>${escape(block.replace(/^#{2,3}\s+/, ''))}</h${level}>`);
    } else if (lines.every((l) => l.startsWith('>'))) {
      out.push(`<blockquote><p>${lines.map((l) => escape(l.replace(/^>\s?/, ''))).join('<br>')}</p></blockquote>`);
    } else {
      out.push(`<p>${lines.map(escape).join('<br>')}</p>`);
    }
  }
  flush();
  return out.join('\n\n');
}

/** HTML (e.g. an AI translation) → the editor's plain-text format. */
export function htmlToText(html: string): string {
  const $ = cheerio.load(`<div id="root">${html}</div>`);
  const blocks: string[] = [];
  $('#root')
    .find('h1, h2, h3, h4, p, li, blockquote')
    .each((_, el) => {
      const node = $(el);
      // Paragraphs inside a quote or a list item are handled by their parent
      if (el.tagName !== 'blockquote' && node.parents('blockquote').length) return;
      if (el.tagName === 'p' && node.parents('li').length) return;
      const text = node.text().replace(/\s+/g, ' ').trim();
      if (!text) return;
      if (/^h[1-4]$/.test(el.tagName)) blocks.push(`## ${text}`);
      else if (el.tagName === 'li') blocks.push(`• ${text}`);
      else if (el.tagName === 'blockquote') blocks.push(`> ${text}`);
      else blocks.push(text);
    });
  if (!blocks.length) return $('#root').text().trim();
  return blocks.join('\n\n');
}
