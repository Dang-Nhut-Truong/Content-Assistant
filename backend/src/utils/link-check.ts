import axios, { AxiosError } from 'axios';
import { lookup } from 'node:dns/promises';
import net from 'node:net';

/**
 * Checks that an article link still opens a page: the domain exists, the server answers and the
 * page is not gone (404/410) or broken (5xx). A link that now redirects to another website (an
 * expired domain parked elsewhere) also counts as dead. Sites that refuse automated visitors
 * (401/403/429) are up, so they count as working.
 */
export interface LinkCheck {
  ok: boolean;
  status?: number;
  finalUrl?: string;
  reason?: string;
}

const cache = new Map<string, { at: number; result: LinkCheck }>();
const CACHE_MS = 10 * 60_000;

const TWO_PART_SUFFIX = /^(com|net|org|gov|edu|co|ac|or|ne|go|blog|art)\.[a-z]{2}$/;

/** "news.example.com.br" → "example.com.br" (good enough to tell one website from another). */
export function siteOf(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, '').split('.');
  const lastTwo = parts.slice(-2).join('.');
  return TWO_PART_SUFFIX.test(lastTwo) ? parts.slice(-3).join('.') : lastTwo;
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  const v6 = ip.toLowerCase();
  return v6 === '::1' || v6 === '::' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe80');
}

async function probe(url: URL): Promise<LinkCheck> {
  try {
    const { address } = await lookup(url.hostname);
    if (isPrivateIp(address)) return { ok: false, reason: 'points to a private network address' };
  } catch {
    return { ok: false, reason: 'the domain does not exist any more' };
  }
  try {
    const res = await axios.get(url.toString(), {
      timeout: 12_000,
      maxRedirects: 5,
      responseType: 'stream',
      validateStatus: () => true,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; FinnishContentAssistant/1.0; link check)',
        Accept: 'text/html,application/xhtml+xml',
      },
    });
    res.data.destroy(); // only the status matters
    const status = res.status;
    const finalUrl: string = res.request?.res?.responseUrl ?? url.toString();
    if (status === 404 || status === 410) return { ok: false, status, finalUrl, reason: `the page no longer exists (${status})` };
    if (status >= 500) return { ok: false, status, finalUrl, reason: `the website returns an error (${status})` };
    const finalHost = new URL(finalUrl).hostname;
    if (siteOf(finalHost) !== siteOf(url.hostname)) {
      return { ok: false, status, finalUrl, reason: `it now redirects to another website (${finalHost})` };
    }
    return { ok: true, status, finalUrl };
  } catch (err) {
    const code = err instanceof AxiosError ? err.code : undefined;
    if (code === 'ECONNABORTED' || code === 'ETIMEDOUT') return { ok: false, reason: 'the website does not respond' };
    if (code === 'ECONNREFUSED' || code === 'ECONNRESET') return { ok: false, reason: 'the website refuses connections' };
    if (code && /CERT|SSL|TLS/i.test(code)) return { ok: false, reason: 'the website has an invalid security certificate' };
    return { ok: false, reason: `the website cannot be reached (${code ?? (err as Error).message})` };
  }
}

export async function checkLink(rawUrl: string): Promise<LinkCheck> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'not a valid URL' };
  }
  if (!['http:', 'https:'].includes(url.protocol)) return { ok: false, reason: 'not a web link' };
  const hit = cache.get(url.toString());
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;
  let result = await probe(url);
  // One more try for slow or flaky servers (not for missing domains or missing pages)
  if (!result.ok && result.status === undefined && result.reason !== 'the domain does not exist any more') result = await probe(url);
  cache.set(url.toString(), { at: Date.now(), result });
  return result;
}
