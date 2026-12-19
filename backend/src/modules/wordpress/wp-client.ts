import axios, { type AxiosResponse, type Method } from 'axios';
import { HttpError } from '../../utils/http-error.js';

export interface WpCredentials {
  url: string;
  username: string;
  password: string;
}

export interface WpUser {
  id: number;
  name: string;
  canPublish: boolean;
}

type Auth = { mode: 'basic'; header: string } | { mode: 'cookie'; cookie: string; nonce: string };

interface Session {
  key: string;
  apiRoot: string;
  /** true: routes go in ?rest_route= (sites without pretty permalinks). */
  query: boolean;
  auth: Auth;
  user: WpUser;
  expires: number;
}

const SESSION_TTL_MS = 20 * 60_000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) FinnishContentAssistant/1.0';
const sessions = new Map<string, Session>();
/** Logins in progress: articles published at the same time share one login instead of racing each other. */
const connecting = new Map<string, Promise<Session>>();

/** Error from WordPress, shown to the editor as is. */
export class WpError extends HttpError {
  constructor(message: string, status = 502, code = 'WORDPRESS_ERROR') {
    super(status, message, undefined, code);
  }
}

/** "https://Example.com/blog/" → "https://example.com/blog". Only https (http for localhost). */
export function normalizeSiteUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`);
  } catch {
    throw new WpError('The site address is not a valid URL', 400, 'BAD_REQUEST');
  }
  const local = ['localhost', '127.0.0.1', '::1'].includes(url.hostname) || url.hostname.endsWith('.local');
  // http:// typed for a public site: use https:// instead, so the password is never sent unencrypted
  if (url.protocol !== 'https:' && !local) url.protocol = 'https:';
  // Pasted admin links (…/wp-admin/post.php?…) still point at the site root
  const path = url.pathname.replace(/\/(wp-admin|wp-login\.php|wp-json).*$/i, '').replace(/\/+$/, '');
  return `${url.protocol}//${url.host.toLowerCase()}${path}`;
}

const sessionKey = (c: WpCredentials) => `${c.url}\n${c.username}\n${c.password}`;

/** Text of a WordPress error body ({code, message}) or a short status line. */
function describe(res: AxiosResponse): string {
  const d = res.data as { message?: string; code?: string } | string | undefined;
  if (d && typeof d === 'object' && d.message) return stripTags(d.message);
  return `HTTP ${res.status}`;
}

const stripTags = (s: string) => s.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

function networkError(err: unknown, url: string): never {
  const code = (err as { code?: string }).code;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') throw new WpError(`Cannot find ${new URL(url).host}: check the site address`);
  if (code === 'ECONNABORTED' || code === 'ETIMEDOUT') throw new WpError(`${new URL(url).host} did not answer in time`, 504, 'WORDPRESS_TIMEOUT');
  if (code === 'ECONNREFUSED' || code === 'ECONNRESET') throw new WpError(`${new URL(url).host} refused the connection`);
  if (code?.startsWith('ERR_TLS') || code?.includes('CERT')) throw new WpError(`The SSL certificate of ${new URL(url).host} is not valid`);
  throw new WpError(`Could not reach the site: ${(err as Error).message}`);
}

async function raw(method: Method, url: string, opts: { headers?: Record<string, string>; data?: unknown; timeout?: number } = {}) {
  try {
    return await axios.request({
      method,
      url,
      data: opts.data,
      headers: { 'User-Agent': UA, Accept: 'application/json, text/html;q=0.9', ...opts.headers },
      timeout: opts.timeout ?? 30_000,
      maxRedirects: 0,
      maxBodyLength: Infinity,
      maxContentLength: 50 * 1024 * 1024,
      validateStatus: () => true,
    });
  } catch (err) {
    networkError(err, url);
  }
}

function routeUrl(s: Pick<Session, 'apiRoot' | 'query'>, route: string, params?: Record<string, string | number>) {
  const qs = new URLSearchParams(Object.entries(params ?? {}).map(([k, v]) => [k, String(v)])).toString();
  if (s.query) return `${s.apiRoot}?rest_route=${encodeURIComponent(route)}${qs ? `&${qs}` : ''}`;
  return `${s.apiRoot}${route}${qs ? `?${qs}` : ''}`;
}

/** Finds the REST API: /wp-json/ normally, ?rest_route= when pretty permalinks are off. */
async function discover(site: string): Promise<{ apiRoot: string; query: boolean }> {
  const isApi = (r: AxiosResponse) => r.status === 200 && typeof r.data === 'object' && Array.isArray((r.data as { namespaces?: unknown }).namespaces);
  const pretty = await raw('GET', `${site}/wp-json/`);
  if (isApi(pretty)) {
    if (!(pretty.data.namespaces as string[]).includes('wp/v2')) throw new WpError('The WordPress REST API (wp/v2) is turned off on this site');
    return { apiRoot: `${site}/wp-json`, query: false };
  }
  // A redirect to another address (www / non-www, http → https)
  const moved = pretty.headers.location as string | undefined;
  if (pretty.status >= 300 && pretty.status < 400 && moved) {
    throw new WpError(`The site redirects to ${moved.replace(/\/wp-json\/?$/, '')}: enter that address instead`, 400, 'BAD_REQUEST');
  }
  const plain = await raw('GET', `${site}/?rest_route=/`);
  if (isApi(plain)) return { apiRoot: `${site}/`, query: true };
  if (pretty.status === 401 || pretty.status === 403) throw new WpError('The site blocks its REST API (a security plugin may be turning it off). Allow the REST API for logged-in users.');
  throw new WpError('This address is not a WordPress site, or its REST API is turned off');
}

function toUser(data: { id: number; name: string; capabilities?: Record<string, boolean> }): WpUser {
  return { id: data.id, name: data.name, canPublish: Boolean(data.capabilities?.publish_posts) };
}

/** Application password (or any Basic-auth plugin). */
async function tryBasic(c: WpCredentials, api: { apiRoot: string; query: boolean }) {
  // Application passwords are shown with spaces; WordPress accepts them with or without
  const header = `Basic ${Buffer.from(`${c.username}:${c.password}`).toString('base64')}`;
  const res = await raw('GET', routeUrl(api, '/wp/v2/users/me', { context: 'edit' }), { headers: { Authorization: header } });
  if (res.status === 200) return { auth: { mode: 'basic' as const, header }, user: toUser(res.data) };
  return { failure: res };
}

/** Cookie jar for the login flow: name → value. */
function absorb(jar: Map<string, string>, res: AxiosResponse) {
  for (const line of (res.headers['set-cookie'] as string[] | undefined) ?? []) {
    const [pair] = line.split(';');
    const eq = pair.indexOf('=');
    if (eq < 1) continue;
    const name = pair.slice(0, eq).trim();
    const value = pair.slice(eq + 1).trim();
    if (!value || value === 'deleted' || /expires=Thu, 01[- ]Jan[- ]1970/i.test(line)) jar.delete(name);
    else jar.set(name, value);
  }
}
const cookieHeader = (jar: Map<string, string>) => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');

/** Normal WordPress login (wp-login.php), then a REST nonce for the session. */
async function tryCookie(c: WpCredentials, api: { apiRoot: string; query: boolean }) {
  const jar = new Map<string, string>([['wordpress_test_cookie', 'WP%20Cookie%20check']]);
  const loginUrl = `${c.url}/wp-login.php`;
  const page = await raw('GET', loginUrl, { headers: { Cookie: cookieHeader(jar) } });
  absorb(jar, page);
  if (page.status === 404) throw new WpError('The login page wp-login.php was not found (it may have been moved by a security plugin). Use an Application Password instead.');
  const html = typeof page.data === 'string' ? page.data : '';
  if (/g-recaptcha|h-captcha|cf-turnstile|captcha/i.test(html)) {
    throw new WpError('The login page has a CAPTCHA. Create an Application Password in WordPress (Users → Profile) and use it as the password here.');
  }

  const form = new URLSearchParams({ log: c.username, pwd: c.password, rememberme: 'forever', 'wp-submit': 'Log In', redirect_to: `${c.url}/wp-admin/`, testcookie: '1' });
  const res = await raw('POST', loginUrl, {
    data: form.toString(),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Cookie: cookieHeader(jar), Referer: loginUrl, Origin: new URL(c.url).origin },
  });
  absorb(jar, res);
  if (![...jar.keys()].some((k) => k.startsWith('wordpress_logged_in_'))) {
    const body = typeof res.data === 'string' ? res.data : '';
    const msg = body.match(/id="login_error"[^>]*>([\s\S]*?)<\/div>/i)?.[1];
    if (msg) throw new WpError(`WordPress refused the login: ${stripTags(msg)}`, 422, 'WORDPRESS_LOGIN');
    if (/two.?factor|2fa|authentication code|verification code/i.test(body)) {
      throw new WpError('This account uses two-factor login. Create an Application Password in WordPress (Users → Profile) and use it as the password here.', 422, 'WORDPRESS_LOGIN');
    }
    throw new WpError('WordPress refused the login: wrong username or password', 422, 'WORDPRESS_LOGIN');
  }

  const cookie = cookieHeader(jar);
  const nonceRes = await raw('GET', `${c.url}/wp-admin/admin-ajax.php?action=rest-nonce`, { headers: { Cookie: cookie } });
  const nonce = typeof nonceRes.data === 'string' ? nonceRes.data.trim() : String(nonceRes.data ?? '');
  if (nonceRes.status !== 200 || !/^[a-f0-9]{6,20}$/i.test(nonce)) {
    throw new WpError('Logged in, but WordPress did not give an API key for the session. Use an Application Password instead.');
  }
  const me = await raw('GET', routeUrl(api, '/wp/v2/users/me', { context: 'edit' }), { headers: { Cookie: cookie, 'X-WP-Nonce': nonce } });
  if (me.status !== 200) throw new WpError(`Logged in, but the REST API refused the session: ${describe(me)}`);
  return { auth: { mode: 'cookie' as const, cookie, nonce }, user: toUser(me.data) };
}

/** Logs in (or reuses a recent session) and checks the user may publish. */
export async function connect(c: WpCredentials, fresh = false): Promise<Session> {
  const key = sessionKey(c);
  const cached = sessions.get(key);
  if (!fresh && cached && cached.expires > Date.now()) return cached;
  const pending = connecting.get(key);
  if (pending) return pending;
  const attempt = login(c, key).finally(() => connecting.delete(key));
  connecting.set(key, attempt);
  return attempt;
}

async function login(c: WpCredentials, key: string): Promise<Session> {

  const api = await discover(c.url);
  const basic = await tryBasic(c, api);
  let result: { auth: Auth; user: WpUser };
  if ('auth' in basic) {
    result = basic as { auth: Auth; user: WpUser };
  } else {
    // A normal password (not an application password), or the host strips the Authorization header
    try {
      result = await tryCookie(c, api);
    } catch (err) {
      const code = (basic.failure.data as { code?: string } | undefined)?.code;
      if (err instanceof WpError && err.code === 'WORDPRESS_LOGIN' && code === 'incorrect_password') {
        throw new WpError('WordPress refused the login: wrong username or password', 422, 'WORDPRESS_LOGIN');
      }
      throw err;
    }
  }
  if (!result.user.canPublish) throw new WpError(`The WordPress user "${result.user.name}" is not allowed to publish posts (needs the Author, Editor or Administrator role)`, 403, 'WORDPRESS_FORBIDDEN');

  const session: Session = { key, ...api, auth: result.auth, user: result.user, expires: Date.now() + SESSION_TTL_MS };
  sessions.set(key, session);
  return session;
}

export const forgetSession = (c: WpCredentials) => sessions.delete(sessionKey(c));

/** One REST call; logs in again once when the session has expired. */
export async function wpRequest<T>(
  c: WpCredentials,
  method: Method,
  route: string,
  opts: { params?: Record<string, string | number>; data?: unknown; headers?: Record<string, string>; timeout?: number } = {},
): Promise<{ data: T; session: Session }> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const session = await connect(c, attempt > 0);
    const authHeaders: Record<string, string> =
      session.auth.mode === 'basic' ? { Authorization: session.auth.header } : { Cookie: session.auth.cookie, 'X-WP-Nonce': session.auth.nonce };
    const res = await raw(method, routeUrl(session, route, opts.params), { data: opts.data, timeout: opts.timeout, headers: { ...authHeaders, ...opts.headers } });
    if (res.status >= 200 && res.status < 300) return { data: res.data as T, session };
    const code = (res.data as { code?: string } | undefined)?.code;
    if (attempt === 0 && (res.status === 401 || code === 'rest_cookie_invalid_nonce' || code === 'rest_not_logged_in')) {
      sessions.delete(session.key);
      continue;
    }
    if (res.status === 413) throw new WpError('The file is too large for this WordPress site (upload limit)');
    throw new WpError(`WordPress: ${describe(res)}`, res.status === 403 ? 403 : 502, res.status === 403 ? 'WORDPRESS_FORBIDDEN' : 'WORDPRESS_ERROR');
  }
  throw new WpError('WordPress keeps refusing the session');
}
