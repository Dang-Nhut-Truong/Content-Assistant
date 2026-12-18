/**
 * Normalises a URL (use lowercasePath for Facebook Page URLs, whose usernames are case-insensitive;
 * post IDs such as pfbid... are case-sensitive, so post URLs keep their path case) so duplicates can be detected reliably:
 * lowercase host, strip "www."/"m." for facebook, drop hash, tracking params and trailing slash.
 */
const TRACKING_PARAMS = /^(utm_|fbclid$|mibextid$|__cft__|__tn__|ref$|rdid$|share_url$|sfnsn$|paipv$|eav$)/i;

export function normalizeUrl(input: string, opts: { lowercasePath?: boolean } = {}): string {
  const url = new URL(input.trim());
  if (opts.lowercasePath) url.pathname = url.pathname.toLowerCase();
  url.hash = '';
  url.hostname = url.hostname.toLowerCase();
  if (/(^|\.)facebook\.com$/.test(url.hostname) || url.hostname === 'fb.com') {
    url.hostname = 'www.facebook.com';
  }
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAMS.test(key)) url.searchParams.delete(key);
  }
  let out = url.toString();
  if (out.endsWith('/') && url.pathname !== '/') out = out.slice(0, -1);
  else if (url.pathname === '/' && !url.search) out = out.replace(/\/$/, '');
  return out;
}

export function isFacebookUrl(input: string): boolean {
  try {
    const host = new URL(input).hostname.toLowerCase();
    return /(^|\.)facebook\.com$/.test(host) || host === 'fb.com' || host === 'fb.watch';
  } catch {
    return false;
  }
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/å/g, 'a')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}
