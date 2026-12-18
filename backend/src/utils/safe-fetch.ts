import axios from 'axios';
import { lookup } from 'node:dns/promises';
import net from 'node:net';
import { badRequest } from './http-error.js';

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127);
  }
  const v6 = ip.toLowerCase();
  return v6 === '::1' || v6 === '::' || v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe80') || v6.startsWith('::ffff:127.') || v6.startsWith('::ffff:10.') || v6.startsWith('::ffff:192.168.');
}

/** Fetches a public web page (http/https only, no private network targets, size + time limits). */
export async function fetchPublicHtml(rawUrl: string): Promise<{ html: string; finalUrl: string }> {
  const url = new URL(rawUrl);
  if (!['http:', 'https:'].includes(url.protocol)) throw badRequest('Only http(s) URLs are supported');
  const { address } = await lookup(url.hostname);
  if (isPrivateIp(address)) throw badRequest('This address is not allowed');

  const response = await axios.get<string>(url.toString(), {
    timeout: 15_000,
    maxContentLength: 5 * 1024 * 1024,
    maxRedirects: 3,
    responseType: 'text',
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; FinnishContentAssistant/1.0; +manual-editorial-tool)',
      Accept: 'text/html,application/xhtml+xml',
    },
    beforeRedirect: (options) => {
      const host = String(options.hostname ?? '');
      if (net.isIP(host) && isPrivateIp(host)) throw badRequest('Redirect to a private address is not allowed');
    },
    validateStatus: (s) => s >= 200 && s < 300,
  });
  const contentType = String(response.headers['content-type'] ?? '');
  if (!contentType.includes('html')) throw badRequest('The URL does not point to an HTML page');
  return { html: response.data, finalUrl: response.request?.res?.responseUrl ?? url.toString() };
}
