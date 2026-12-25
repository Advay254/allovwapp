import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { guestCookieName, validateSession } from '../auth/auth-session.js';
import { isGuestUser } from '../members/guest-service.js';
import { APP_VERSION, DASHBOARD_PATHS } from '@allov/shared';
import type { AppContext } from '../lib/context.js';
import { getSettings } from '../settings/settings-store.js';
import { enforce, limiter } from './rate-limit.js';
import { loadLanding } from './landing.js';
import type { Spa } from './spa.js';

const PUBLIC_FILES = [
  'favicon.svg',
  'logo.svg',
  'logo-symbol.svg',
  'logo-white.svg',
  'logo-dark.svg',
];

export function registerPublicRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  spa: Spa,
  webDist: string | null,
): void {
  const { config } = ctx;

  // Always 200 while the process is alive, so a deploy goes green even with a slow database.
  app.get('/health', async () => {
    const state = ctx.database.state;
    return {
      status: 'ok',
      version: APP_VERSION,
      database: state.status,
      ...(state.status === 'error' && state.reason ? { databaseReason: state.reason } : {}),
    };
  });

  app.get('/robots.txt', async (request, reply) => {
    enforce(
      reply,
      limiter.hit(`public:${request.ip}`, getSettings(ctx).instance().security.publicPerMinute),
    );
    // The dashboard path is never listed here. It is protected by sign in, not by secrecy.
    return reply
      .type('text/plain; charset=utf-8')
      .header('cache-control', 'public, max-age=3600')
      .send(`User-agent: *\nAllow: /\n\nSitemap: ${config.baseUrl}/sitemap.xml\n`);
  });

  app.get('/sitemap.xml', async (request, reply) => {
    enforce(
      reply,
      limiter.hit(`public:${request.ip}`, getSettings(ctx).instance().security.publicPerMinute),
    );
    return reply
      .type('application/xml; charset=utf-8')
      .header('cache-control', 'public, max-age=3600')
      .send(
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
          `  <url><loc>${config.baseUrl}/</loc></url>\n` +
          `  <url><loc>${config.baseUrl}/docs</loc></url>\n` +
          '</urlset>\n',
      );
  });

  const landing = loadLanding(config.baseUrl);

  app.get('/', async (request, reply) => {
    enforce(
      reply,
      limiter.hit(`public:${request.ip}`, getSettings(ctx).instance().security.publicPerMinute),
    );
    reply.type('text/html; charset=utf-8').header('cache-control', 'public, max-age=300');
    if (landing) reply.header('Content-Security-Policy', landing.csp);
    return reply.send(landing?.html ?? spa.publicPage());
  });

  const cookie = guestCookieName(config.secureCookies);
  /** True for a live guest session. With no database the answer is no. */
  const isGuestVisit = async (request: FastifyRequest): Promise<boolean> => {
    const token = request.cookies[cookie];
    if (!token || !ctx.database.isReady()) return false;
    try {
      const session = await validateSession(ctx.database.db, token);
      return session ? await isGuestUser(ctx.database.db, session.userId) : false;
    } catch (err) {
      request.log.warn({ err }, 'could not check a guest session');
      return false;
    }
  };
  const page = (reply: FastifyReply, html: string) =>
    reply.type('text/html; charset=utf-8').header('cache-control', 'no-store').send(html);

  // The admin pages are only the app's shell. A guest session opens nothing there, because the API
  // reads the member cookie for it, so it is never a reason to hide the sign in page.
  const serveAdmin = async (_request: FastifyRequest, reply: FastifyReply) =>
    page(reply, spa.dashboard(config.adminPath));
  // The guest dashboard is only for a live guest session. Everyone else gets the code page.
  const serveGuest = async (request: FastifyRequest, reply: FastifyReply) =>
    (await isGuestVisit(request))
      ? page(reply, spa.dashboard(config.guestPath))
      : reply.header('cache-control', 'no-store').redirect(`${config.guestPath}/login`);

  const mount = (base: string, handler: typeof serveAdmin) => {
    for (const sub of DASHBOARD_PATHS) {
      if (base === config.guestPath && sub === '/login') continue;
      app.get(`${base}${sub}`, handler);
      app.get(`${base}${sub}/`, handler);
    }
    // A session's own page and a flow's editor.
    app.get(`${base}/sessions/*`, handler);
    app.get(`${base}/flows/*`, handler);
  };
  mount(config.adminPath, serveAdmin);
  mount(config.guestPath, serveGuest);
  const guestLogin = async (_request: FastifyRequest, reply: FastifyReply) =>
    page(reply, spa.dashboard(config.guestPath));
  app.get(`${config.guestPath}/login`, guestLogin);
  app.get(`${config.guestPath}/login/`, guestLogin);

  if (webDist) {
    for (const file of PUBLIC_FILES) {
      app.get(`/${file}`, async (_request, reply) =>
        reply
          .type('image/svg+xml')
          .header('cache-control', 'public, max-age=86400')
          .sendFile(file, webDist),
      );
    }
  }
}
