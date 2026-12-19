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

/**
 * The root address of a Facebook Page/profile, whatever sub-page was pasted:
 * - https://www.facebook.com/<username>            (…/photos, …/posts, ?ref=… dropped)
 * - https://www.facebook.com/profile.php?id=<id>   (Pages without a username: the id is what identifies them)
 */
export function facebookPageRoot(input: string): string {
  const url = new URL(input.trim());
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0]?.toLowerCase() === 'profile.php') {
    const id = url.searchParams.get('id');
    if (!id || !/^\d+$/.test(id)) throw new Error('This profile link has no id (it should look like facebook.com/profile.php?id=123…)');
    return `https://www.facebook.com/profile.php?id=${id}`;
  }
  // facebook.com/people/<name>/<id> is another form of a Page without username
  if (parts[0]?.toLowerCase() === 'people' && parts[2] && /^\d+$/.test(parts[2])) return `https://www.facebook.com/profile.php?id=${parts[2]}`;
  if (!parts[0]) throw new Error('This is not a Facebook Page link');
  return `https://www.facebook.com/${parts[0].toLowerCase()}`;
}

/** Short label of a Page root, used as its name until the real name is known. */
export function facebookPageSlug(root: string): string {
  const url = new URL(root);
  return url.searchParams.get('id') ? `profile ${url.searchParams.get('id')}` : (url.pathname.split('/').filter(Boolean)[0] ?? root);
}
